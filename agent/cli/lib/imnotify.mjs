/**
 * imnotify.mjs —— CLI 侧 IM 通知推送（企微/飞书/钉钉群机器人 webhook）
 *
 * R7-A：任务完成后把「⏱ 任务完成：<摘要>」推到所有 enabled 渠道；CLI 无窗口概念，恒推。
 *
 * 设计约束（与 docs/official/win/R7A-契约.md 同步，CLI 侧独立实现同规则）：
 *  - **零 npm 依赖**：全部用 Node 18+ 内置（node:fs / node:crypto / 全局 fetch）；
 *  - 存储：~/.coder176/imnotify.json，POSIX 0600；权限不是 0600 时**拒绝使用并警告**
 *    （Windows 无 POSIX mode，校验简化为存在性 + 提示，契约 §2 允许）；
 *  - 掩码规则：前 12 字符 + '****' + 后 4 字符；长度 <20 时整体 '****'（出 CLI 一律掩码）；
 *  - 协议三家：wecom `{msgtype:'text',text:{content}}` errcode===0；
 *    feishu `{msg_type:'text',content:{text}}` code===0（或旧版 StatusCode===0）；
 *    dingtalk `{msgtype:'text',text:{content}}` errcode===0，加签走 Node crypto
 *    hmac-sha256(secret, timestamp+'\n'+secret) → base64 → urlencode 追加到 URL；
 *  - 节流（推送侧统一）：每渠道最小间隔 1s；60s 滑动窗口计数 wecom/dingtalk 20、feishu 100，
 *    超限**丢弃并警告**；内容一致 5s 内去重；
 *  - 单次 POST 10s 超时（AbortSignal.timeout）；错误码 → 人话中文。
 *
 * 共享常量（平台枚举/域名表/掩码规则）—— 与 R7A-契约.md 同步（契约 §6：CLI 侧复制一份，不放 shared）。
 */
import { createHmac } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, unlinkSync, statSync, chmodSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

// ============ 常量（与 R7A-契约.md §1/§2/§5 同步；复制于契约，勿单方面改） ============

/** 平台枚举（契约 §1） */
export const PLATFORMS = ['wecom', 'feishu', 'dingtalk']

/** 平台展示名（CLI 输出用） */
export const PLATFORM_NAMES = { wecom: '企业微信', feishu: '飞书', dingtalk: '钉钉' }

/** 各平台 webhook 必须命中的官方域名（契约 §1） */
export const PLATFORM_HOSTS = {
  wecom: 'qyapi.weixin.qq.com',
  feishu: 'open.feishu.cn',
  dingtalk: 'oapi.dingtalk.com'
}

/** webhook 长度上限（契约 §1：>2048 一律拒绝） */
export const MAX_WEBHOOK_LEN = 2048

/** 平台消息体上限（正文超限截断 + …(截断)；取各家保守值） */
// v0.71.2(R7B · C-08/C-12 对齐)：按**字节**计 per-platform（与主进程一致：
// 企微 4000 / 飞书 30000 / 钉钉 20000）—— 此前按字符 {2048/4096/20000},
// CJK 2048 字符=6144 字节超企微 4096 上限必被 45002 拒。
const BODY_LIMIT_BYTES = { wecom: 4000, feishu: 30000, dingtalk: 20000 }

/** 按字节截断（与主进程 truncateByBytes 同语义:粗退到安全余量 + …(截断)） */
function truncateByBytes(s, maxBytes) {
  const buf = Buffer.from(String(s || ''), 'utf8')
  if (buf.length <= maxBytes) return String(s || '')
  let out = String(s || '')
  while (out && Buffer.byteLength(out, 'utf8') > maxBytes - 16) {
    out = out.slice(0, Math.max(0, Math.floor(out.length * 0.9)))
  }
  return `${out}…(截断)`
}

/** 60s 滑动窗口每渠道条数上限（契约 §5） */
const WINDOW_LIMIT = { wecom: 20, feishu: 100, dingtalk: 20 }
const WINDOW_MS = 60_000

/** 渠道内最小发送间隔（契约 §5） */
const MIN_INTERVAL_MS = 1_000

/** 相同内容 5s 内去重（契约 §5） */
const DEDUP_MS = 5_000

/** 单次 POST 超时（契约 §5） */
const POST_TIMEOUT_MS = 10_000

/** 测试消息文案（契约 §3，与桌面端逐字一致） */
// v0.71.2(R7B · C-08 对齐)：全角标点与主进程逐字一致（此前半角冒号/逗号违约「逐字一致」）
export const TEST_MESSAGE = '✅ 176Coder 测试消息：如果你看到这条，说明通知配置成功了'

// ============ 校验（契约 §1） ============

/**
 * 校验平台名。
 * @returns {string|null} 合法时 null；否则人话错误
 */
export function validatePlatform(platform) {
  const p = String(platform || '').trim().toLowerCase()
  if (!PLATFORMS.includes(p)) {
    return `不支持的平台「${platform || '(空)'}」:只支持 wecom(企业微信) / feishu(飞书) / dingtalk(钉钉)`
  }
  return null
}

/**
 * 校验 webhook(https:// 前缀 + 平台官方域名 + 长度上限)。
 * @returns {string|null} 合法时 null;否则人话错误(「不是有效的 xx webhook 地址」)
 */
export function validateWebhook(platform, webhook) {
  const p = String(platform || '').trim().toLowerCase()
  const url = String(webhook || '').trim()
  if (url.length > MAX_WEBHOOK_LEN) {
    return `不是有效的 ${PLATFORM_NAMES[p] || p} webhook 地址:超过 ${MAX_WEBHOOK_LEN} 字符上限`
  }
  if (!/^https:\/\//.test(url)) {
    return `不是有效的 ${PLATFORM_NAMES[p] || p} webhook 地址:必须以 https:// 开头${url.startsWith('http://') ? '(不接受 http://)' : ''}`
  }
  let u
  try {
    u = new URL(url)
  } catch {
    return `不是有效的 ${PLATFORM_NAMES[p] || p} webhook 地址:URL 格式不合法`
  }
  const want = PLATFORM_HOSTS[p]
  if (!want || u.host.toLowerCase() !== want) {
    return `不是有效的 ${PLATFORM_NAMES[p] || p} webhook 地址:域名必须是 ${want}(收到 ${u.host})`
  }
  return null
}

/**
 * 校验 secret(仅 dingtalk,SEC 开头)。
 * @returns {string|null}
 */
export function validateSecret(platform, secret) {
  const p = String(platform || '').trim().toLowerCase()
  const s = String(secret || '').trim()
  if (!s) return null
  if (p !== 'dingtalk') {
    return `平台 ${PLATFORM_NAMES[p] || p} 不支持 secret(加签密钥仅钉钉机器人使用)`
  }
  if (!s.startsWith('SEC')) {
    return `钉钉加签密钥必须以 SEC 开头(收到「${s.slice(0, 12)}…」)`
  }
  return null
}

/** 掩码(契约 §2):前 12 + '****' + 后 4;长度 <20 整体 '****' */
export function maskWebhook(webhook) {
  const s = String(webhook || '')
  if (s.length < 20) return '****'
  return s.slice(0, 12) + '****' + s.slice(-4)
}

// ============ 存储(契约 §2:~/.coder176/imnotify.json,0600) ============

/**
 * imnotify.json 路径。可用 CODER176_IM_NOTIFY_FILE 覆盖(测试用),
 * 默认 ~/.coder176/imnotify.json(注意:CLI 配置根是 ~/.config/coder176,而 IM 通知
 * 按契约钉在 ~/.coder176 —— 与桌面端 electron-store 数据目录同族,不由 configHome 派生)。
 */
export function imNotifyFilePath() {
  const env = String(process.env.CODER176_IM_NOTIFY_FILE || '').trim()
  if (env) return env
  return join(homedir(), '.coder176', 'imnotify.json')
}

/**
 * 读取全部渠道配置。
 * 文件不存在 → 空 channels(视为未配置);
 * JSON 损坏 → { error }(人话);
 * POSIX 权限非 0600 → { error }(拒绝使用并警告,契约 §2);
 * Windows → 简化为存在性 + 提示(无 POSIX mode 可校验)。
 *
 * @returns {{ channels: Record<string, {enabled:boolean, webhook:string, secret?:string, keyword?:string}> } | { error: string }}
 */
export function loadImNotify() {
  const p = imNotifyFilePath()
  if (!existsSync(p)) return { channels: {} }
  let raw
  try {
    raw = readFileSync(p, 'utf8')
  } catch (e) {
    return { error: `IM 通知配置读取失败(${p}):${e?.message || e}` }
  }
  let data
  try {
    data = JSON.parse(raw)
  } catch {
    return { error: `IM 通知配置文件损坏(不是合法 JSON):${p}。请删除后用 coder176 notify set 重新配置。` }
  }
  // POSIX 权限校验(Windows 无 mode 可比,跳过并在调用方提示)
  if (process.platform !== 'win32') {
    try {
      const mode = statSync(p).mode & 0o777
      if (mode !== 0o600) {
        return {
          error: `IM 通知配置文件权限不是 0600(当前 ${mode.toString(8)}),出于安全拒绝使用:${p}。` +
            `请执行 chmod 600 "${p}" 修复,或删除后用 coder176 notify set 重新配置。`
        }
      }
    } catch { /* stat 失败按通过(读都读到了) */ }
  }
  const channels = {}
  const rawChannels = data && typeof data === 'object' && data.channels && typeof data.channels === 'object' ? data.channels : {}
  for (const plat of PLATFORMS) {
    const v = rawChannels[plat]
    if (!v || typeof v !== 'object') continue
    channels[plat] = {
      enabled: v.enabled === true,
      webhook: String(v.webhook || ''),
      ...(typeof v.secret === 'string' && v.secret ? { secret: v.secret } : {}),
      ...(typeof v.keyword === 'string' && v.keyword ? { keyword: v.keyword } : {})
    }
  }
  return { channels }
}

/**
 * 写入单个渠道(patch 语义,契约 §3:set 传掩码值 = 保持不变)。
 * @returns {{ ok: true, channel: object } | { ok: false, error: string }}
 */
export function setChannel(platform, patch) {
  const p = String(platform || '').trim().toLowerCase()
  const platErr = validatePlatform(p)
  if (platErr) return { ok: false, error: platErr }
  if (!patch || typeof patch !== 'object') return { ok: false, error: 'patch 必须是对象' }

  const cur = loadImNotify()
  if (cur.error) return { ok: false, error: cur.error }
  const prev = cur.channels[p] || { enabled: false, webhook: '' }

  // 逐字段应用;掩码值(含 '****')= 保持不变(同 models:set 还原语义)
  const next = {
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : prev.enabled,
    webhook: typeof patch.webhook === 'string' ? (patch.webhook.includes('****') ? prev.webhook : patch.webhook.trim()) : prev.webhook,
    secret: typeof patch.secret === 'string' ? (patch.secret.includes('****') ? prev.secret : patch.secret.trim()) : prev.secret,
    keyword: typeof patch.keyword === 'string' ? (patch.keyword.includes('****') ? prev.keyword : patch.keyword.trim()) : prev.keyword
  }
  // 首次配置(此前该渠道不存在)且给了 webhook、未显式指定 enabled → 默认启用
  // (验收 C1:用户 set 完直接 notify test,不该再手动开一次开关)
  if (!cur.channels[p] && patch.webhook !== undefined && typeof patch.enabled !== 'boolean' && next.webhook) {
    next.enabled = true
  }
  // 空字符串 = 清除字段;webhook 清空且未显式指定 enabled 时一并回落 false——
  // 「清空保存 = 恢复未配置状态」(验收 T9);显式 enabled patch 优先于回落
  if (next.webhook === '') {
    if (typeof patch.enabled !== 'boolean') next.enabled = false
    delete next.secret
    delete next.keyword
  }
  if (next.secret === '') delete next.secret
  if (next.keyword === '') delete next.keyword

  // enabled=true 必须有 webhook(空 = 未配置状态,契约 T9「清空保存 = 恢复未配置」)
  if (next.enabled && !next.webhook) {
    return { ok: false, error: `开启 ${PLATFORM_NAMES[p]} 渠道需要先配置 webhook(用 --webhook <url>)` }
  }
  // 配了 webhook 必须通过校验
  if (next.webhook) {
    const wErr = validateWebhook(p, next.webhook)
    if (wErr) return { ok: false, error: wErr }
  }
  const sErr = validateSecret(p, next.secret)
  if (sErr) return { ok: false, error: sErr }

  const channels = { ...cur.channels, [p]: next }
  const writeErr = saveImNotify(channels)
  if (writeErr) return { ok: false, error: writeErr }
  return { ok: true, channel: { ...next, webhook: maskWebhook(next.webhook) } }
}

/** 原子落盘(tmp + rename,POSIX 0600)。失败返回人话 error,成功返回 null。 */
function saveImNotify(channels) {
  const p = imNotifyFilePath()
  try {
    mkdirSync(join(p, '..'), { recursive: true })
  } catch (e) {
    return `无法创建配置目录:${e?.message || e}`
  }
  const tmp = `${p}.tmp-${process.pid}`
  const payload = JSON.stringify({ channels }, null, 2) + '\n'
  try {
    writeFileSync(tmp, payload, { encoding: 'utf8', mode: 0o600 })
    if (process.platform !== 'win32') {
      try { chmodSync(tmp, 0o600) } catch { /* FAT 等不支持时放行 */ }
    }
    renameSync(tmp, p)
  } catch (e) {
    try { if (existsSync(tmp)) unlinkSync(tmp) } catch { /* ignore */ }
    return `配置写入失败(${p}):${e?.message || e}`
  }
  return null
}

// ============ 协议层(契约 §5) ============

/**
 * 构造各平台 payload(纯函数,测试可复算断言)。
 * @param {string} platform
 * @param {string} content 正文(keyword 前置与截断在这里做)
 */
export function buildPayload(platform, content) {
  const p = String(platform || '').trim().toLowerCase()
  // v0.71.2(R7B · C-08/C-12 对齐)：截断按字节 per-platform(与主进程同语义)
  const text = truncateByBytes(String(content || ''), BODY_LIMIT_BYTES[p] || 4000)
  if (p === 'feishu') return { msg_type: 'text', content: { text } }
  return { msgtype: 'text', text: { content: text } }
}

/**
 * 钉钉加签:URL 追加 &timestamp=<ms>&sign=<urlencode(base64(hmac-sha256(secret, timestamp+'\n'+secret)))>
 * 纯函数(timestamp 可注入,测试可复算断言)。
 */
export function signDingtalkUrl(webhook, secret, timestampMs = Date.now()) {
  const ts = String(timestampMs)
  const hmac = createHmac('sha256', secret).update(`${ts}\n${secret}`).digest('base64')
  const sign = encodeURIComponent(hmac)
  const sep = webhook.includes('?') ? '&' : '?'
  return `${webhook}${sep}timestamp=${ts}&sign=${sign}`
}

/** keyword 前置(契约 §5:content 前置 keyword 以过关键词校验) */
// v0.71.2(R7B · C-08 对齐):与主进程同判据 —— `includes`(正文任意位置含关键词
// 即不重复前置);此前用 `startsWith`(首字包含才跳过,语义与主进程不同)。
export function applyKeyword(content, keyword) {
  const k = String(keyword || '').trim()
  if (!k) return String(content || '')
  const c = String(content || '')
  if (c.includes(k)) return c
  return `${k} ${c}`
}

/** 平台 errcode/msg → 人话中文(契约 §5) */
export function humanizeError(platform, resp) {
  const p = String(platform || '').trim().toLowerCase()
  const name = PLATFORM_NAMES[p] || p
  const code = resp?.errcode ?? resp?.code ?? resp?.StatusCode
  const msg = String(resp?.errmsg || resp?.msg || resp?.StatusMessage || '')
  // 成功判定不在人话化里(见 sendOnce);这里只做失败映射
  const known = [
    [/关键词|keyword|不匹配/i, `关键词不匹配:请核对机器人安全设置的「自定义关键词」,或用 --keyword 配置一致的词`],
    [/机器人.*(不存在|被移|被删)|not exist|invalid webhook/i, `机器人不存在或被移除:请到群里重新添加机器人并更新 webhook`],
    [/限流|频率|too fast|rate.?limit/i, `被限流,10 分钟后再试(每分钟条数超上限)`],
    [/加签|sign|secret/i, `加签失败:请核对 --secret 填的 SEC 密钥与机器人安全设置里的一致`],
    [/ip.*(白名单|不在)|allow.?list/i, `IP 不在机器人白名单:请到机器人安全设置里调整`]
  ]
  for (const [re, human] of known) {
    if (re.test(msg)) return `${name}发送失败(${code ?? ''}):${human}`
  }
  return `${name}发送失败(errcode=${code ?? '未知'}):${msg || '平台未返回错误说明'}`
}

// ============ 节流(契约 §5:1s 间隔 + 60s 滑窗 20/100/20 + 5s 去重) ============

/** 进程内节流状态(每渠道独立) */
const throttleState = new Map()

function stateOf(platform) {
  let s = throttleState.get(platform)
  if (!s) {
    s = { lastSendAt: 0, lastBody: '', lastBodyAt: 0, window: [] }
    throttleState.set(platform, s)
  }
  return s
}

/**
 * 节流决策(纯查询,不改变状态;真正入账在 sendOnce 成功后)。
 * @returns {string|null} 拒发原因(null = 放行)
 */
/**
 * v0.71.2(R7B · C-08 对齐):返回形态对齐主进程 —— drop(带 why/message)|
 * delayMs(不足最小间隔,**延迟**而非丢弃;契约 §5「每渠道队列最小间隔 1s」的
 * 队列语义)|null。此前不足 1s 直接丢弃字符串,与主进程(延迟补发)漂移。
 */
export function throttleCheck(platform, body, now = Date.now()) {
  const p = String(platform || '').trim().toLowerCase()
  const s = stateOf(p)
  // 1. 5s 同内容去重
  if (body === s.lastBody && s.lastBodyAt && now - s.lastBodyAt < DEDUP_MS) {
    return { drop: true, why: 'dedup', message: `渠道 ${PLATFORM_NAMES[p] || p} 5s 内重复内容,已去重丢弃` }
  }
  // 2. 60s 滑窗超限丢弃
  s.window = s.window.filter((t) => now - t < WINDOW_MS)
  if (s.window.length >= (WINDOW_LIMIT[p] || 20)) {
    return { drop: true, why: 'window', message: `渠道 ${PLATFORM_NAMES[p] || p} 60s 滑窗超限(${s.window.length}/${WINDOW_LIMIT[p]}),已丢弃并警告` }
  }
  // 3. 不足最小间隔 → 延迟(调用方 setTimeout 补;与主进程 dispatchThrottled 同语义)
  if (s.lastSendAt && now - s.lastSendAt < MIN_INTERVAL_MS) {
    return { delayMs: MIN_INTERVAL_MS - (now - s.lastSendAt) }
  }
  return null
}

/** 发送成功后入账节流窗口 */
export function throttleMark(platform, body, now = Date.now()) {
  const s = stateOf(String(platform || '').trim().toLowerCase())
  s.lastSendAt = now
  if (body !== s.lastBody) { s.lastBody = body; s.lastBodyAt = now }
  else s.lastBodyAt = now
  s.window.push(now)
  s.window = s.window.filter((t) => now - t < WINDOW_MS)
}

/** 重置节流(测试用) */
export function resetThrottle() { throttleState.clear() }

// ============ 发送 ============

/**
 * 单渠道发送一次(内部函数;不查 enabled,不节流——由上层 notifyFanout 决定)。
 * @param {object} channel { webhook, secret?, keyword? }
 * @param {string} content 正文
 * @param {object} [opts] { fetchImpl?, now? }(测试注入)
 * @returns {Promise<{ok:true} | {ok:false, error:string}>}
 */
export async function sendOnce(platform, channel, content, opts = {}) {
  const p = String(platform || '').trim().toLowerCase()
  const doFetch = opts.fetchImpl || (typeof fetch === 'function' ? fetch : null)
  if (!doFetch) return { ok: false, error: '当前运行时没有 fetch(Node 18+ 内置)' }
  if (!channel?.webhook) return { ok: false, error: `渠道 ${PLATFORM_NAMES[p] || p} 未配置 webhook` }

  const text = applyKeyword(content, channel.keyword)
  const payload = buildPayload(p, text)
  let url = channel.webhook
  if (p === 'dingtalk' && channel.secret) {
    url = signDingtalkUrl(channel.webhook, channel.secret, opts.now ?? Date.now())
  }

  let res
  try {
    res = await doFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(POST_TIMEOUT_MS)
    })
  } catch (e) {
    const msg = String(e?.message || e)
    if (e?.name === 'TimeoutError' || e?.name === 'AbortError' || /timeout|aborted/i.test(msg)) {
      return { ok: false, error: `${PLATFORM_NAMES[p] || p}发送超时(10s 上限):请检查网络后重试` }
    }
    return { ok: false, error: `${PLATFORM_NAMES[p] || p}发送失败(网络错误):${msg.slice(0, 120)}` }
  }

  let resp = null
  try {
    resp = await res.json()
  } catch {
    return { ok: false, error: `${PLATFORM_NAMES[p] || p}返回了非 JSON 响应(HTTP ${res.status})` }
  }
  // 成功判定(契约 §5)
  // v0.71.2(R7B · C-08 对齐):与主进程同严格形态 —— 此前多一条「飞书缺
  // code/StatusCode 时按 HTTP 200 放行」的 fail-open 分支(forge 响应面),
  // 主进程是严格 code===0 / StatusCode===0,双格式兼容但缺字段=失败。
  let ok = false
  if (p === 'feishu') {
    if ('code' in resp) ok = Number(resp.code) === 0
    else if ('StatusCode' in resp) ok = Number(resp.StatusCode) === 0
  } else if ('errcode' in resp) {
    ok = Number(resp.errcode) === 0
  }
  if (!ok) {
    return { ok: false, error: humanizeError(p, resp) }
  }
  return { ok: true }
}

/**
 * headless 任务收尾扇出(契约 §4:CLI 无窗口概念,恒推)。
 * fire-and-forget 语义:单渠道失败仅 warn,不影响任务本身与其它渠道。
 * @param {object} opts { title, body, channels?, loadImpl?, fetchImpl?, warn?, now? }
 * @returns {Promise<Array<{platform, ok, error?}>>} 各渠道结果(仅回报,不影响退出码)
 */
export async function notifyFanout(opts = {}) {
  const title = String(opts.title || '')
  const body = String(opts.body || '')
  const content = body ? `${title}\n${body}` : title
  const warn = typeof opts.warn === 'function' ? opts.warn : (m) => process.stderr.write(`[coder176] [notify] ${m}\n`)
  const load = opts.loadImpl || loadImNotify
  const loaded = load()
  if (loaded.error) {
    warn(loaded.error)
    return []
  }
  const channels = opts.channels || loaded.channels
  const results = []
  for (const plat of PLATFORMS) {
    const ch = channels[plat]
    if (!ch || !ch.enabled || !ch.webhook) continue
    const bodyKey = `${plat}:${content}`
    const verdict = throttleCheck(plat, bodyKey, Date.now())
    if (verdict && verdict.drop) {
      warn(verdict.message)
      results.push({ platform: plat, ok: false, error: verdict.message })
      continue
    }
    // v0.71.2(R7B · C-08 对齐):不足最小间隔 → 延迟补发(而非丢弃,与主进程同语义)
    if (verdict && verdict.delayMs > 0) {
      await new Promise((r) => setTimeout(r, verdict.delayMs))
    }
    // v0.71.2(R7B · C-09 对齐):发送决策点立即记账(在途 POST 也计数,防双双
    // 穿透最小间隔;失败保守保留)—— 此前发送成功后才记账。
    throttleMark(plat, bodyKey, Date.now())
    try {
      const r = await sendOnce(plat, ch, content, { fetchImpl: opts.fetchImpl, now: Date.now() })
      if (!r.ok) warn(r.error)
      results.push({ platform: plat, ...r })
    } catch (e) {
      const m = `渠道 ${PLATFORM_NAMES[plat] || plat} 推送异常:${e?.message || e}`
      warn(m)
      results.push({ platform: plat, ok: false, error: m })
    }
  }
  return results
}

// ============ 消息文案(契约 §4) ============

/** 任务摘要 ≤60 字(超限截断加 …) */
export function summarize(text, maxLen = 60) {
  const s = String(text || '').replace(/\s+/g, ' ').trim()
  if (s.length <= maxLen) return s
  return s.slice(0, maxLen - 1) + '…'
}

/**
 * headless 任务完成通知文案。
 * @param {object} r 任务结果({ status, sessionId, answer?, error?, model?, provider? })
 * @param {string} taskPrompt 首条用户提问(headless 场景即 -p 内容)
 * @returns {{ title: string, body: string }}
 */
export function taskDoneMessage(r, taskPrompt) {
  const failed = String(r?.status || '') !== 'success'
  const title = failed ? '⚠️ 任务失败:' : '⏱ 任务完成:'
  const summary = summarize(taskPrompt || r?.sessionId || '无标题任务')
  const detail = failed
    ? summarize(String(r?.error || '未知错误'), 60)
    : summarize(String(r?.answer || ''), 60)
  const body = detail && detail !== summary ? `${summary} — ${detail}` : summary
  return { title, body: summarize(body, 120) }
}
