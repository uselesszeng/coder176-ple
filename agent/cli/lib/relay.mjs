/**
 * relay.mjs —— PLE 参赛版：任务容器 HTTP Relay 客户端（传输层）
 *
 * 赛事架构：agent 跑在 serve 容器，任务文件在隔离的任务容器里。taskbridge.py 的
 * Relay 在 serve 容器本地起一个带随机 token 的 HTTP 服务，把 exec / read_file /
 * write_file 转发成 WebSocket 协议请求。本模块是 coder176 工具层到该 Relay 的
 * 唯一通道（参考官方 sample_submissions/pi-opus/task-tools.ts 的 relay() 实现）。
 *
 * 触发条件：env TASK_RELAY_URL 存在（由 harness.py 通过 Relay.env() 注入）。
 * 未设置时本模块不参与任何执行路径 —— 本地模式行为逐字不变。
 *
 * 传输选型：用 node:http 直连 127.0.0.1（与 pi-opus 范例一致），不走 fetch ——
 * 评测环境注入了 HTTP(S)_PROXY / NODE_USE_ENV_PROXY，模型流量必须走 egress 代理，
 * 而本地 Relay 流量必须绕开代理（Relay.env() 已设 NO_PROXY，双保险）。
 */
import http from 'node:http'
import path from 'node:path'

/** Relay 基址（含每会话随机 token 路径段），空串 = 本地模式 */
export const TASK_RELAY_URL = String(process.env.TASK_RELAY_URL || '').trim()
/** 任务容器工作目录：相对路径一律相对它解析；命令一律先 cd 进去 */
export const TASK_WORKDIR = String(process.env.TASK_WORKDIR || '').trim() || '/'

export function relayEnabled() {
  return !!TASK_RELAY_URL
}

/** POSIX shell 单引号转义（与 pi-opus task-tools.ts 的 quote() 同口径） */
export function shQuote(s) {
  return `'${String(s).replace(/'/g, `'\\''`)}'`
}

/**
 * 把工具入参路径解析成任务容器内的绝对路径（Linux posix 语义）。
 * 相对路径相对 TASK_WORKDIR；绝对路径原样归一。空路径 / NUL 抛错。
 * 注意：这里刻意不做「必须落在工作目录内」的判定 —— 任务容器本身就是隔离沙箱，
 * 赛事要求全自主操作整个容器（与本地模式的 safeJoin 越界闸不同）。
 */
export function taskPath(p) {
  const s = String(p ?? '').trim()
  if (!s) throw new Error('路径为空')
  if (s.includes('\0')) throw new Error('路径含 NUL 字节')
  return path.posix.isAbsolute(s)
    ? path.posix.normalize(s)
    : path.posix.normalize(path.posix.join(TASK_WORKDIR, s))
}

/**
 * 向 Relay 发一个 POST 请求并等结果。
 * HTTP 200 时原样返回解析后的 JSON（含 ok:false 的业务失败，由工具层格式化 ERROR）；
 * 非 200 / 网络错误 / 超时抛错（executeToolRemote 的 catch 统一收敛成 ERROR 回执）。
 * @param {'exec'|'read_file'|'write_file'} route
 * @param {object} body
 * @param {number} [timeoutMs] 本地等待上限（默认 exec 650s / 其余 130s）
 */
export function relayCall(route, body, timeoutMs) {
  const url = new URL(`${TASK_RELAY_URL}/${route}`)
  const data = Buffer.from(JSON.stringify(body))
  const waitMs = timeoutMs ?? (route === 'exec' ? 650_000 : 130_000)
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': data.length }
      },
      (res) => {
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => {
          try {
            const out = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
            if (res.statusCode !== 200) {
              reject(new Error(out.error || `relay answered ${res.statusCode}`))
            } else {
              resolve(out)
            }
          } catch (e) {
            reject(e)
          }
        })
        res.on('error', reject)
      }
    )
    req.setTimeout(waitMs, () => {
      req.destroy(new Error(`relay 请求超时（${route}，${Math.round(waitMs / 1000)}s）`))
    })
    req.on('error', reject)
    req.end(data)
  })
}
