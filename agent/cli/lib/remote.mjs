/**
 * remote —— 反向连接远程控制的**服务端**（跑在 Linux 上）。
 *
 * 架构（为什么这样设计）：
 *   Linux 内网/无公网 IP 也能被访问 —— Linux 端**主动外连**到你自建的云端中转，
 *   双方都去连中转，谁都不需要开放入站端口。中转只做「按 token 分发的消息队列」，
 *   不解密内容（端到端仍可再加一层加密，本次先保证 token 鉴权 + 只对自己开放）。
 *
 * 安全基线（用户明确「只给自己用 + 允许任意命令 + 无人值守」，故放宽）：
 *   - 配对 token（一次性生成，存本地 0600），exec 帧必须携带（业务层鉴权，R5 起）；
 *   - relay 服务口令（--relay-token）与配对 token 分离（P1-2，R5 起）；
 *   - **只监听回环 + 单一固定中转地址**，不做端口暴露；
 *   - 全量审计日志（远端发来的每条命令都记）；
 *   - 危险命令默认**仍需本机确认**，可用 --allow-any 关闭该保护（无人值守时务必知悉后果）。
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync, statSync, renameSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { childEnv } from './proc.mjs'
import { isDangerous as coreIsDangerous } from '../../src/shared/toolcore/danger.gen.mjs'

/** 审计日志路径 */
export function auditPath(configHome) {
  return join(configHome, 'remote-audit.log')
}

/** 配对凭据路径（0600） */
export function credPath(configHome) {
  return join(configHome, 'remote-cred.json')
}

/** 审计日志单文件上限（超过滚动为 .1，防无限增长 —— P3-4） */
const AUDIT_MAX_BYTES = 10 * 1024 * 1024

/** 生成/读取本机配对凭据（不存在则创建） */
export function ensureCred(configHome) {
  const p = credPath(configHome)
  if (existsSync(p)) {
    try {
      const c = JSON.parse(readFileSync(p, 'utf8'))
      if (c && c.token) return c
    } catch {
      // 损坏则重建 —— 必须提醒：重建后 token 变了，Windows 端旧 --token 全部失效（P3-8 顺带）
      process.stderr.write(`[coder176] 警告：配对凭据文件损坏，已重建（${p}）。\n[coder176] 重建后设备 token 已变化，Windows 端需用新打印的 token 重新连接。\n`)
    }
  }
  const cred = {
    token: randomBytes(24).toString('base64url'),
    deviceId: randomBytes(6).toString('hex'),
    createdAt: new Date().toISOString(),
  }
  try {
    mkdirSync(configHome, { recursive: true })
    writeFileSync(p, JSON.stringify(cred, null, 2), { mode: 0o600 })
  } catch {
    // P3-8：写盘失败不再完全静默 —— 凭据只存内存时 daemon 与 client 各自生成不同 token，
    // 用户无法察觉为何配对失败。至少提醒一句。
    process.stderr.write(`[coder176] 警告：凭据文件写入失败（${p}），本凭据仅存内存 —— 重启后 token 会变，Windows 端需同步使用本次会话打印的 token。\n`)
  }
  return cred
}

/** 常量时间比较 token，避免时序侧信道 */
export function tokenMatches(a, b) {
  const ba = Buffer.from(String(a || ''))
  const bb = Buffer.from(String(b || ''))
  if (ba.length !== bb.length || ba.length === 0) return false
  return timingSafeEqual(ba, bb)
}

/** 写审计（一行 JSON，追加；超过 10MB 滚动为 .1 —— P3-4） */
export function audit(configHome, entry) {
  const p = auditPath(configHome)
  try {
    try {
      if (existsSync(p) && statSync(p).size > AUDIT_MAX_BYTES) {
        try { unlinkSync(p + '.1') } catch { /* ignore */ }
        renameSync(p, p + '.1')
      }
    } catch { /* 轮转失败不阻断 */ }
    const line = JSON.stringify({ ts: new Date().toISOString(), ...entry }) + '\n'
    appendFileSync(p, line, 'utf8')
  } catch {
    /* 审计失败不阻断主流程，但应尽量不发生 */
  }
}

/**
 * 危险命令识别（即使开了 --allow-any，也建议保留本机确认）。
 * 目的：防止 Windows 端被劫持后，Linux 机器被无声地 destructive 操作。
 */
export function isDangerous(cmd) {
  // #915：这里曾是第 5 份手抄危险表（14 条，R7 时代），远端 exec 闸门对 27 条破坏命令漏 21 条。
  // 现在与桌面端 / CLI 共用 shared 一处真值源，判据随 toolcore 一起演进。
  return coreIsDangerous(String(cmd || ''), 'unix')
}

/** 统一截断：超过 maxBytes 截断并标注（P3-2：stdout 与 stderr 口径一致、独立标注） */
function clip(s, maxBytes, note) {
  return s.length > maxBytes ? s.slice(0, maxBytes) + '\n…(' + note + ')' : s
}

/**
 * 命令执行器（async，P3-1）：把远程请求变成一次本机执行，强制超时 + 截断输出。
 * R5 起为 async spawn —— spawnSync 会阻塞事件循环最长 120s（心跳发不出、消息收不了）。
 * 截断口径：stdout / stderr 各自独立按 maxBytes 截断，truncated 与 stderrTruncated
 * 分别标注（旧实现 stderr 固定 4096 且截断不可见）。
 * 超时：先 SIGTERM，5s 仍不退再 SIGKILL（旧 spawnSync 只发 SIGTERM 不升级）。
 */
export function execCommandAsync(cmd, opts = {}) {
  const { cwd = process.cwd(), timeoutMs = 120000, maxBytes = 256 * 1024 } = opts
  return new Promise((resolve) => {
    const started = Date.now()
    let child
    try {
      child = spawn('sh', ['-c', String(cmd)], {
        cwd,
        // v0.57.15（monkey R7）：与 run_command 同族第三处 —— 原样透传 process.env 会让
        // 远端 exec 的 `env`/`set` 直接读出 API key 与 relay 口令（含 taskkill/ldd 一族）。
        env: childEnv({ DEBIAN_FRONTEND: 'noninteractive' }),
      })
    } catch (e) {
      resolve({
        cmd: String(cmd), exitCode: 1, signal: null,
        stdout: '', stderr: `执行失败：${e?.message || e}`,
        durationMs: Date.now() - started, truncated: false, stderrTruncated: false,
      })
      return
    }
    let out = ''
    let err = ''
    let outTrunc = false
    let errTrunc = false
    let killed = false
    let sig = null
    let escalation = null
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (c) => {
      if (out.length < maxBytes) out += c
      else outTrunc = true
    })
    child.stderr.on('data', (c) => {
      if (err.length < maxBytes) err += c
      else errTrunc = true
    })
    const timer = setTimeout(() => {
      killed = true
      try { child.kill('SIGTERM') } catch { /* ignore */ }
      // R6-P2-2（monkey6）：Windows 下 SIGTERM 只杀 sh.exe 本体，孙进程（如 sleep）会继承
      // stdio 管道句柄继续存活 —— 'close' 要等命令自然跑完才触发，超时形同虚设。
      // 与 proc.mjs killTree 同口径：win32 用 taskkill /T /F 杀整棵树。
      if (process.platform === 'win32' && child.pid) {
        try { spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).unref?.() } catch { /* ignore */ }
      }
      escalation = setTimeout(() => {
        try { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL') } catch { /* ignore */ }
      }, 5000)
      if (typeof escalation.unref === 'function') escalation.unref()
    }, timeoutMs)
    child.on('error', (e) => {
      clearTimeout(timer)
      if (escalation) clearTimeout(escalation)
      resolve({
        cmd: String(cmd), exitCode: 1, signal: null,
        stdout: clip(out, maxBytes, '输出已截断'), stderr: clip(`执行失败：${e?.message || e}\n` + err, maxBytes, '已截断'),
        durationMs: Date.now() - started, truncated: outTrunc, stderrTruncated: errTrunc,
      })
    })
    let settled = false
    const finish = (code, signal) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (escalation) clearTimeout(escalation)
      sig = signal || null
      // killed（超时）语义与旧 spawnSync 版一致：124（timeout 惯例）
      const exitCode = killed ? 124 : (code === null ? (sig ? 124 : 1) : code)
      resolve({
        cmd: String(cmd),
        exitCode,
        signal: sig,
        stdout: clip(out, maxBytes, '输出已截断'),
        stderr: clip(err, maxBytes, '已截断'),
        durationMs: Date.now() - started,
        truncated: outTrunc || out.length > maxBytes,
        stderrTruncated: errTrunc || err.length > maxBytes,
      })
    }

    // v0.57.15（评审 R7-D）：**超时必须以 `exit` 为准，而不是 `close`**。
    //
    // 根因：`sh -c '<cmd>'` 下，SIGTERM 杀掉的是 sh 本体，命令本体（如 `sleep 5`）
    // 是**孙进程**，它继承了 stdout/stderr 管道句柄继续存活 → Node 的 `close`
    // （= 所有 stdio 关闭）要等孙进程结束才触发。实测：
    //   发 SIGTERM 于 1000ms → `exit` 1003ms（杀对了）→ `close` 5001ms（被孙进程拖住）
    // 原实现在 `close` 里 resolve，于是「timeoutMs=1000」的调用实测耗时 5005ms，
    // 超时形同虚设（与 R6-P2-2 在 Windows 上修的是同族问题，Linux 侧漏了）。
    //
    // 这里补一个 `exit` 兜底：一旦我们**主动**杀过（killed=true），`exit` 即视为终态，
    // 不再等 stdout/stderr 排空 —— 超时场景下残余输出本就无关紧要，及时返回才是要务。
    // 非超时的正常结束仍走 `close`，保证输出收集完整。
    child.on('exit', (code, signal) => {
      if (killed) finish(code, signal)
    })
    child.on('close', (code, signal) => finish(code, signal))
  })
}

/**
 * 命令执行器（同步版，保留向后兼容）： daemon 已改用 execCommandAsync（P3-1）；
 * 此实现供脚本/测试等同步场景使用。注意：会阻塞调用线程最长 timeoutMs。
 */
export function execCommand(cmd, opts = {}) {
  const { cwd = process.cwd(), timeoutMs = 120000, maxBytes = 256 * 1024 } = opts
  const started = Date.now()
  // 用 sh -c 以支持管道；超时则 kill（spawnSync 的 timeout 会发 SIGTERM）。
  const r = spawnSync('sh', ['-c', String(cmd)], {
    cwd,
    timeout: timeoutMs,
    encoding: 'utf8',
    maxBuffer: maxBytes,
    // v0.57.15（monkey R7）：同族第四处（execCommand 同步版），同样剥凭据。
    env: childEnv({ DEBIAN_FRONTEND: 'noninteractive' }),
  })
  const out = String(r.stdout || '')
  const err = String(r.stderr || '')
  return {
    cmd: String(cmd),
    exitCode: r.status === null ? (r.signal ? 124 : 1) : r.status,
    signal: r.signal || null,
    stdout: clip(out, maxBytes, '输出已截断'),
    stderr: clip(err, maxBytes, '已截断'),
    durationMs: Date.now() - started,
    truncated: out.length > maxBytes,
    // R5-X2：判定口径与实际截断上限一致（曾误用固定 4096，与 clip 的 maxBytes 不符）
    stderrTruncated: err.length > maxBytes,
  }
}

/** 生成给用户看的连接指引（R5：双 token 说明 + 断开文案纠正 P3-3） */
export function connectionHint(configHome, relay) {
  const cred = ensureCred(configHome)
  return [
    '',
    '══════ 远程控制已就绪 ══════',
    `本机设备 ID : ${cred.deviceId}`,
    `配对 Token : ${cred.token}`,
    `中转服务器 : ${relay}`,
    '',
    '在你的 Windows 上运行（需要两个 token）：',
    `  node coder176-remote-client.mjs --relay ${relay} --relay-token <中转服务口令> --token ${cred.token} --device ${cred.deviceId}`,
    '',
    '说明：',
    '  · --relay-token 是中转服务器的口令（relay 启动时 --token-file 的内容），只用于连上中转',
    `  · --token 是本机配对 Token（上面打印的 ${cred.token.slice(0, 4)}…），等同你机器的完整控制权`,
    '安全提醒：',
    '  · 两个 Token 都不要发给任何人',
    '  · 所有远程操作会记录到 ~/.config/coder176/remote-audit.log（超 10MB 自动滚动为 .1）',
    '  · 断开：Ctrl+C（守护仅在当前终端运行；无人值守可用 systemd 常驻）',
    '══════════════════════════════',
  ].join('\n')
}
