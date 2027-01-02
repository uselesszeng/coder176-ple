/**
 * auth.mjs —— OAuth 设备流 + 登录态管理
 *
 * 设计：
 *  - 设备流（RFC 8628）：CLI 显示 user_code + verification_uri，用户在其他设备浏览器完成登录，
 *    CLI 侧轮询 token endpoint 直到拿到 access/refresh token；
 *  - 登录态落盘：与 sessions 同目录（configHome()/auth.json），0600 权限（POSIX），
 *    原子写（tmp + rename）防半截文件；
 *  - 刷新：access_token 过期前 60s 用 refresh_token 静默换新；刷新失败 → 降级报「登录态过期，
 *    请重新执行 coder176 auth login」；
 *  - 与 API key 的关系：config.toml 的 api_key 优先级高于 OAuth token（显式配置 > 自动登录）。
 *
 * 本文件为协议实现骨架：端点路径（/oauth/device_flow 的 start/token/refresh 段）走
 * OpenAI 兼容 provider 扩展约定，具体由 provider 服务方实现；CLI 侧只负责轮询与缓存。
 */
import * as fs from 'node:fs'
import { join } from 'node:path'
import { configHome } from './config.mjs'

const AUTH_FILE = () => join(configHome(), 'auth.json')
const REFRESH_MARGIN_MS = 60_000

/** 读取本地登录态。无/损坏返回 null（不抛错）。 */
export function loadAuth(providerName) {
  try {
    const raw = fs.readFileSync(AUTH_FILE(), 'utf8')
    const data = JSON.parse(raw)
    // M6（monkey6）：数组里混入 null/标量（历史污染或半截写）时跳过，不让一条坏记录
    // 把整个 provider 的登录态打成 null。
    const entry = Array.isArray(data.providers)
      ? data.providers.find((p) => p && typeof p === 'object' && p.provider === providerName)
      : null
    if (!entry) return null
    return entry
  } catch {
    return null
  }
}

/**
 * 写入本地登录态（原子：tmp + rename；POSIX 0600）。
 * @param {object} entry { provider, access_token, refresh_token, expires_at(ms), user? }
 */
export function saveAuth(entry) {
  // M6（monkey6）：entry 形态守卫 —— 旧实现 saveAuth(null)/缺 provider 的 entry 会
  // 原样写进 providers 数组（[null]），此后 loadAuth 对所有 provider 返回 null、
  // 下一次 saveAuth 永久 TypeError（读 auth.json 的 filter 炸在 null 上）——
  // 一条坏记录把整个 OAuth 存储打挂。这里入口拒绝，读回时自愈（剔除坏条目）。
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    throw new Error('saveAuth：登录态条目必须是对象')
  }
  if (typeof entry.provider !== 'string' || !entry.provider.trim()) {
    throw new Error('saveAuth：登录态条目缺少合法的 provider 名称')
  }
  if (typeof entry.access_token !== 'string' || !entry.access_token) {
    throw new Error('saveAuth：登录态条目缺少合法的 access_token（必须是非空字符串）')
  }
  const p = AUTH_FILE()
  fs.mkdirSync(configHome(), { recursive: true })
  let all = []
  try {
    const parsed = JSON.parse(fs.readFileSync(p, 'utf8'))
    all = Array.isArray(parsed.providers) ? parsed.providers : []
  } catch { /* 首次/损坏：按空存储处理（自愈） */ }
  all = all.filter((x) => x && typeof x === 'object' && typeof x.provider === 'string' && x.provider !== entry.provider)
  all.push(entry)
  const payload = JSON.stringify({ providers: all }, null, 2)
  const tmp = `${p}.tmp-${process.pid}`
  fs.writeFileSync(tmp, payload, 'utf8')
  try {
    if (process.platform !== 'win32') fs.chmodSync(tmp, 0o600)
    fs.renameSync(tmp, p)
  } catch (e) {
    try { fs.unlinkSync(tmp) } catch { /* ignore */ }
    throw e
  }
}

/** 删除某 provider 的登录态（auth logout） */
export function clearAuth(providerName) {
  try {
    const p = AUTH_FILE()
    if (!fs.existsSync(p)) return
    const data = JSON.parse(fs.readFileSync(p, 'utf8'))
    // M6（monkey6）：读回时同样剔除坏条目，过滤在守卫后做（旧写法 x.provider 会炸在 null 上）
    data.providers = (Array.isArray(data.providers) ? data.providers : [])
      .filter((x) => x && typeof x === 'object' && typeof x.provider === 'string' && x.provider !== providerName)
    const tmp = `${p}.tmp-${process.pid}`
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8')
    fs.renameSync(tmp, p)
  } catch { /* 清不掉不影响主流程 */ }
}

/** 取一个可用的 access_token（自动刷新）。返回 null 表示无登录态或刷新失败。 */
export async function getAccessToken(providerName, baseUrl, httpFetch = fetch) {
  const entry = loadAuth(providerName)
  // v0.57.0（monkey R4 修复）：登录态字段类型防御 —— access_token/refresh_token 必须是
  // 非空字符串（数字/对象/空串都会产生畸形 Authorization 头或错误刷新决策）。
  if (!entry || typeof entry.access_token !== 'string' || !entry.access_token) return null
  if (entry.refresh_token != null && typeof entry.refresh_token !== 'string') entry.refresh_token = ''
  if (entry.expires_at != null && !Number.isFinite(Number(entry.expires_at))) entry.expires_at = undefined
  const expiresAt = Number(entry.expires_at || 0)
  if (expiresAt && expiresAt - Date.now() > REFRESH_MARGIN_MS) {
    return entry.access_token
  }
  // 需要刷新
  if (!entry.refresh_token) return null
  try {
    const res = await httpFetch(`${(baseUrl || entry.base_url || '').replace(/\/+$/, '')}/oauth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: entry.refresh_token })
    })
    if (!res.ok) {
      clearAuth(providerName)
      return null
    }
    const body = await res.json()
    // v0.57.0（monkey R4 修复）：刷新响应字段类型校验 —— 服务端返回数字/空串/缺字段时
    // 绝不落盘污染登录态（此前 {access_token: 42} 会原样写入并返回 number）。
    const newAccess = typeof body?.access_token === 'string' && body.access_token ? body.access_token : null
    if (!newAccess) {
      // 响应无有效 token：未彻底过期则降级旧 token，否则清除
      if (expiresAt && expiresAt > Date.now()) return entry.access_token
      clearAuth(providerName)
      return null
    }
    const newRefresh = typeof body?.refresh_token === 'string' && body.refresh_token ? body.refresh_token : entry.refresh_token
    const newExpires = Number.isFinite(Number(body?.expires_at)) && Number(body?.expires_at) > 0
      ? Number(body.expires_at)
      : Date.now() + (Number.isFinite(Number(body?.expires_in)) && Number(body?.expires_in) > 0 ? Number(body.expires_in) : 3600) * 1000
    const refreshed = {
      ...entry,
      access_token: newAccess,
      refresh_token: newRefresh,
      expires_at: newExpires
    }
    saveAuth(refreshed)
    return refreshed.access_token
  } catch {
    return expiresAt && expiresAt > Date.now() ? entry.access_token : null
  }
}

/**
 * 执行一次设备流登录（轮询直到用户完成或超时）。
 * @param {object} opts
 * @param {string} opts.providerName
 * @param {string} opts.baseUrl       provider 的 OAuth 端点根（如 https://api.example.com）
 * @param {(status: string) => void} [opts.onStatus] 进度输出（默认打印到 stderr）
 * @returns {Promise<object|null>} 成功返回 { user_code 完成, entry }；超时/失败返回 null
 */
export async function oauthDeviceFlow(opts) {
  const { providerName, baseUrl, onStatus } = opts
  const say = onStatus || ((s) => process.stderr.write(`[coder176] ${s}\n`))
  say(`正在启动设备流登录（provider「${providerName}」）…`)

  // 1) 申请 device_code
  let start
  try {
    const res = await fetch(`${baseUrl.replace(/\/+$/, '')}/oauth/device_flow/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: providerName })
    })
    if (!res.ok) { say(`设备流启动失败（HTTP ${res.status}），请改用 API Key 配置。`); return null }
    start = await res.json()
  } catch (e) {
    say(`设备流启动失败（${e?.message || e}），请改用 API Key 配置。`)
    return null
  }

  say(`请在浏览器打开：${start.verification_uri}`)
  say(`输入代码：${start.user_code}`)

  // 2) 轮询 token
  // R6（monkey6）：interval 畸形值（字符串/负数/NaN）防护 —— 旧写法 Math.max(5000, NaN)
  // 结果是 NaN，setTimeout(r, NaN) 变 1ms，轮询退化成打满端点的死循环。
  const startInterval = Number(start?.interval)
  const intervalMs = Math.max(5000, Number.isFinite(startInterval) && startInterval > 0 ? startInterval * 1000 : 5000)
  const startExpires = Number(start?.expires_in)
  const expiresAtMs = Number.isFinite(startExpires) && startExpires > 0 ? startExpires * 1000 : 600_000
  const deadline = Date.now() + expiresAtMs
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, intervalMs))
    let tok
    try {
      const res = await fetch(`${baseUrl.replace(/\/+$/, '')}/oauth/device_flow/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ device_code: start.device_code })
      })
      if (!res.ok) {
        // 授权方错误（slow_down / authorization_pending）：继续轮询
        continue
      }
      tok = await res.json()
    } catch { continue }
    if (tok?.access_token) {
      // M6（monkey6）：token 字段类型契约 —— access_token 必须是非空字符串、
      // refresh_token 若出现必须是字符串、expires_at 必须是有限数。
      // 旧实现 {access_token: 42} 会被原样保存并报「登录成功」，而 getAccessToken
      // 的类型守卫随后永远拒绝它 —— 用户以为登录成功，下次运行却缺凭据。
      const at = typeof tok.access_token === 'string' ? tok.access_token : ''
      if (!at) {
        say('token 端点返回了无效的 access_token（类型不符），继续等待…')
        continue
      }
      const rawExpires = Number(tok.expires_at)
      const entry = {
        provider: providerName,
        access_token: at,
        refresh_token: typeof tok.refresh_token === 'string' ? tok.refresh_token : '',
        expires_at: Number.isFinite(rawExpires) && rawExpires > 0
          ? rawExpires
          : Date.now() + (Number.isFinite(Number(tok.expires_in)) && Number(tok.expires_in) > 0 ? Number(tok.expires_in) : 3600) * 1000,
        user: tok.user || undefined,
        base_url: baseUrl
      }
      try {
        saveAuth(entry)
      } catch (e) {
        // M6（monkey6）：落盘失败（configHome 不可写等）必须闭环 —— 旧实现未捕获异常
        // 直接炸到顶层「未预期的错误」。按配置错误收场（调用方 exit 2）。
        say(`登录态保存失败（${e?.message || e}）。请检查配置目录是否可写后重试。`)
        return null
      }
      say(`登录成功${entry.user ? `（${entry.user}）` : ''}。登录态已保存（0600 权限），后续运行自动复用。`)
      return entry
    }
    say('等待授权完成…')
  }
  say('设备流超时，请重试。')
  return null
}

/**
 * 解析本次运行可用的凭据：api_key（配置/env）优先；否则回退 OAuth 登录态。
 * @returns {{ token?: string, kind?: 'api_key'|'oauth', error?: string }}
 */
export function resolveCredential({ provider, envApiKey }) {
  if (envApiKey) return { token: envApiKey, kind: 'api_key' }
  const tok = loadAuth(provider?.name)?.access_token
  if (tok) return { token: tok, kind: 'oauth' }
  return {
    error:
      '未配置凭据：请在 config.toml 填 api_key，或设置环境变量 CODER176_API_KEY，' +
      '或先执行 coder176 auth login 完成 OAuth 设备流登录'
  }
}
