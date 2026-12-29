/**
 * remote daemon（Linux 端）—— 主动外连中转，接收并执行 Windows 端下发的命令。
 * 由 `coder176 remote on` 启动。
 *
 * v0.57.0 R5 轮修复（monkey 测试 + 评审驱动）：
 *   - P1-2：hello 改发 --relay-token（服务口令）—— 此前发设备 token，relay 必拒（bad relay token），
 *           且 error 帧被静默忽略 → 守护端假在线（打印「已就绪」但永远收不到命令）。
 *   - P1-2 附加：收到 relay 的 error 帧打印原因并落审计；断开后按指数退避重连（原有）。
 *   - M5-4：exec 业务层鉴权 —— exec 帧必须携带设备 token（tok 字段），常量时间比较，
 *           不匹配拒绝执行 + 审计。relay 只认服务口令；谁都能伪造帧的 relay/中间人
 *           不再能直接命令本机（此前 exec 零校验，是比 P1-2 更深的洞）。
 *   - P2-5：重连幂等 —— 此前 error 与 close 各排一个重连 timer（Node socket error 后必触发
 *           close）→ 双 connect churn；且 retry.n 从不归零，退避只会单调涨到 30s。
 *           现改为：error 只记日志，close 统一触发重连，connecting 幂等锁，welcome 时归零。
 *   - P1-3 配套：每 30s 发 ping 心跳（relay 侧读超时 150s 踢除半开连接）。
 *   - P3-1：命令执行从 spawnSync 改为 async spawn + 串行队列 —— 此前同步阻塞事件循环
 *           最长 120s，期间心跳发不出（会被 relay 读超时踢掉）、result 回执之外的消息全部堆积。
 *   - M5-1：接收缓冲上限 1MB —— 恶意/被攻破 relay 灌超长行不再无限吞内存，超限断开重连。
 *   - 可测化：stop() 不再 process.exit（SIGINT/SIGTERM handler 才退出进程），返回 deviceId
 *           与 deviceToken 供测试/上层使用。
 */
import net from 'node:net'
import { ensureCred, tokenMatches, audit, execCommandAsync, isDangerous, connectionHint } from './remote.mjs'

/** 接收缓冲上限：单帧（一行 JSON）最大字节数，超限视为恶意/坏 relay，断开重连 */
const MAX_BUF = 1024 * 1024

/**
 * 启动守护。
 * @param {object} opts
 * @param {string} opts.host 中转主机
 * @param {number} opts.port 中转端口
 * @param {string} opts.relayToken 中转服务口令（与 relay 启动 --token-file 内容一致；P1-2）
 * @param {string} opts.configHome 配置目录（存凭据与审计）
 * @param {boolean} opts.allowAny 关闭危险命令的本机确认（无人值守时用）
 * @param {number} opts.timeoutMs 单条命令超时
 * @param {number} [opts.heartbeatMs=30000] 心跳间隔
 */
export function startRemoteDaemon(opts) {
  const { host, port, relayToken = '', configHome, allowAny = false, timeoutMs = 120000, heartbeatMs = 30000 } = opts
  const cred = ensureCred(configHome)
  const deviceId = cred.deviceId
  let sock = null
  let running = true
  let reconnectTimer = null
  let heartbeat = null
  let reconnecting = false // P2-5 幂等锁：error/close 双触发只排一个重连 timer
  let retryN = 0
  let execChain = Promise.resolve() // P3-1 串行执行队列

  function connect() {
    if (!running) return
    sock = net.createConnection({ host, port })
    let buf = ''
    sock.on('connect', () => {
      // hello 带服务口令（P1-2）：relay 只认 --token-file 里的服务口令；
      // 设备 token 是业务层凭据，放在 exec 帧里（见 handleExec）。
      sock.write(JSON.stringify({ t: 'hello', tok: relayToken, dev: deviceId, role: 'host' }) + '\n')
    })
    sock.on('data', (d) => {
      buf += d.toString('utf8')
      // M5-1：缓冲上限 —— 超过仍无换行，视为恶意流/坏 relay，断开重连（不无限吞内存）
      if (buf.length > MAX_BUF) {
        try { sock.destroy() } catch { /* ignore */ }
        buf = ''
        return
      }
      let i
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i)
        buf = buf.slice(i + 1)
        if (!line.trim()) continue
        let env
        try { env = JSON.parse(line) } catch { continue }
        // R6-P1-1（monkey6）：JSON.parse('null') 返回 null（数字/字符串/数组同理）——
        // 此前直接取 env.t 抛 TypeError 成 uncaughtException，守护进程被一行畸形帧打死。
        // 非对象帧一律静默忽略（与未帧类型同口径）。
        if (!env || typeof env !== 'object' || Array.isArray(env)) continue
        if (env.t === 'welcome') {
          retryN = 0 // 重连成功（P2-5）：退避步进归零
          continue
        }
        if (env.t === 'error') {
          // P1-2 附加：relay 拒绝必须可见（旧实现静默忽略 → 假在线）。
          // relay 发 error 后会断开连接，close 事件触发退避重连。
          const msg = env?.d?.msg || JSON.stringify(env.d || {})
          process.stderr.write(`[remote-daemon] relay 拒绝：${msg}（请检查 remote on 的 --relay-token 是否与 relay 的 --token-file 内容一致）\n`)
          audit(configHome, { ev: 'relay-error', msg: String(msg).slice(0, 200) })
          continue
        }
        if (env.t === 'exec') {
          // M5-4：exec 业务层鉴权 —— 帧必须携带与本机配对的设备 token。
          // relay 层只校验服务口令；拿到服务口令或攻破 relay 的人，若不知道设备
          // token，仍无法命令本机。拒绝时回执 + 落审计（不执行）。
          if (!tokenMatches(env?.tok, cred.token)) {
            audit(configHome, { ev: 'exec-auth-fail', from: String(env?.rt || '').slice(0, 64), cmd: String(env?.d?.cmd || '').slice(0, 200) })
            send({ t: 'result', rt: env.rt, d: { cmd: '', exitCode: 126, stdout: '', stderr: '鉴权失败：exec 缺少或携带错误的设备 token（配对 token 与 remote 状态打印的不一致）。', durationMs: 0, blocked: true, authFail: true } })
            continue
          }
          queueExec(env)
        }
        // 其余帧（pong / 未知类型）：静默忽略（pong 是对心跳的应答，无需处理）
      }
    })
    const retry = () => {
      if (!running || reconnecting) return
      reconnecting = true
      try { sock?.destroy() } catch { /* ignore */ }
      stopHeartbeat()
      // 指数退避重连，上限 30s；welcome 时归零（P2-5）
      const wait = Math.min(30000, 1000 * Math.pow(1.5, ++retryN))
      reconnectTimer = setTimeout(() => { reconnecting = false; connect() }, wait)
    }
    // P2-5：error 不再直接 retry —— Node socket error 后必触发 close，统一由 close 处理，
    // 避免同一断连排两个 timer（双 connect churn）。
    // R5-X1：error 原因打印一行（旧修复版完全静默，排查连接问题无从下手）
    sock.on('error', (e) => {
      process.stderr.write(`[remote-daemon] 连接错误：${e?.message || e}（将自动重连）\n`)
    })
    sock.on('close', retry)
    startHeartbeat()
  }

  function startHeartbeat() {
    stopHeartbeat()
    heartbeat = setInterval(() => {
      // P1-3 配套：30s 心跳。relay 对静默连接 150s 读超时踢除；
      // 同步执行命令的时代心跳会卡死（P3-1 已改 async），现在始终可发。
      send({ t: 'ping' })
    }, heartbeatMs)
    if (typeof heartbeat.unref === 'function') heartbeat.unref()
  }

  function stopHeartbeat() {
    if (heartbeat) { try { clearInterval(heartbeat) } catch { /* ignore */ } heartbeat = null }
  }

  /** P3-1：串行队列 —— exec 逐条执行，不阻塞 data 事件循环（心跳/新消息照常收发） */
  function queueExec(env) {
    execChain = execChain.then(() => handleExec(env)).catch((e) => {
      process.stderr.write(`[remote-daemon] exec 处理异常：${e?.message || e}\n`)
    })
  }

  async function handleExec(env) {
    const cmd = String(env?.d?.cmd || '').trim()
    if (!cmd) return
    const allow = env?.d?.allowAny === true || allowAny
    const danger = isDangerous(cmd)
    audit(configHome, { ev: 'exec', cmd: cmd.slice(0, 200), dangerous: danger, allowed: allow })
    if (danger && !allow) {
      // 无人值守时无法交互确认 → 拒绝并告知原因（安全优先）
      send({ t: 'result', rt: env.rt, d: { cmd, exitCode: 126, stdout: '', stderr: '危险命令已被本机拒绝（未开启 --allow-any）。这是保护措施。', durationMs: 0, dangerous: true, blocked: true } })
      return
    }
    const r = await execCommandAsync(cmd, { timeoutMs }) // P3-1：async，不再阻塞事件循环
    send({ t: 'result', rt: env.rt, d: { ...r, dangerous: danger } })
  }

  function send(obj) {
    try { sock?.write(JSON.stringify(obj) + '\n') } catch { /* ignore */ }
  }

  connect()
  console.log(connectionHint(configHome, `${host}:${port}`))
  console.log('守护已启动，Ctrl+C 停止。\n')

  /** 停守护：清理连接/定时器/审计。不退出进程（SIGINT/SIGTERM handler 才负责 exit）——可测化。 */
  function shutdown(reason = 'stop') {
    if (!running) return
    running = false
    reconnecting = false
    try { if (reconnectTimer) clearTimeout(reconnectTimer) } catch { /* ignore */ }
    stopHeartbeat()
    try { sock?.destroy() } catch { /* ignore */ }
    audit(configHome, { ev: 'daemon-stop', reason })
  }
  process.on('SIGINT', () => { shutdown('sigint'); process.exit(0) })
  process.on('SIGTERM', () => { shutdown('sigterm'); process.exit(0) })
  return { stop: () => shutdown('stop'), deviceId, deviceToken: cred.token }
}
