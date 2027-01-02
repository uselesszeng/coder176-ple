/**
 * config.mjs —— coder176 配置加载
 *
 * 优先级（高 → 低）：命令行 > 环境变量 > config.toml > 内置默认
 * 配置文件：~/.config/coder176/config.toml（可用 --config 或 CODER176_HOME 覆盖根目录）
 *
 * config.toml 结构：
 *   default_provider = "agnes"
 *   default_model = "agnes-3.0-flash"
 *   timeout_minutes = 30
 *   max_turns = 64                   # 留空 / 0 / 负数 = 不设轮次上限（到限自动总结收尾）
 *
 *   [providers.agnes]
 *   base_url = "https://apihub.agnes-ai.com/v1"
 *   api_key = ""                     # 也可用环境变量 CODER176_API_KEY
 *   models = ["agnes-3.0-flash"]
 *
 * 环境变量覆盖：
 *   CODER176_API_KEY   覆盖默认 provider 的 api_key
 *   CODER176_BASE_URL  覆盖默认 provider 的 base_url
 *   CODER176_MODEL     覆盖 default_model
 *
 * CNB 云原生零配置：检测到 CNB_REPO_SLUG + CNB_TOKEN（平台注入）时自动注册
 * cnb provider（baseURL 动态推导 ${CNB_API_ENDPOINT:-https://api.cnb.cool}/
 * ${CNB_REPO_SLUG}/-/ai-ide/v2，模型 deepseek-v4-flash）；无任何显式配置时
 * 成为默认 provider。见 cli/lib/cnb.mjs。
 */
import { readFileSync, existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve as resolvePath } from 'node:path'
import { parseToml } from './toml.mjs'
import { isCnbEnv, cnbBaseURL, CNB_MODEL_ID, CNB_MODEL_PRESETS } from './cnb.mjs'

/** 依次取第一个非空的环境变量值（trim 后） */
function firstEnv(...names) {
  for (const n of names) {
    const v = String(process.env[n] || '').trim()
    if (v) return v
  }
  return ''
}

/** 配置根目录（~/.config/coder176），可用 CODER176_HOME 覆盖 */
export function configHome() {
  const env = firstEnv('CODER176_HOME', 'C176CODER_HOME', '176CODER_HOME')
  if (env) return resolvePath(env)
  return join(homedir(), '.config', 'coder176')
}

export function defaultConfigPath() {
  return join(configHome(), 'config.toml')
}

export const CONFIG_EXAMPLE = `# coder176 配置（~/.config/coder176/config.toml）
default_provider = "agnes"
default_model = "agnes-3.0-flash"
timeout_minutes = 30

[providers.agnes]
base_url = "https://apihub.agnes-ai.com/v1"
api_key = ""                       # 留空则读环境变量 CODER176_API_KEY
models = ["agnes-3.0-flash"]

# 可以配置多个 provider，用 -m <modelId> 选用
# [providers.openai]
# base_url = "https://api.openai.com/v1"
# api_key = "<YOUR_API_KEY>"
# models = ["gpt-4o-mini", "o4-mini"]
`

/**
 * 加载配置。返回 { config, errors, configPath }。
 * 结构非法的行不会中断加载（记录到 errors），但缺文件时 errors 为空、config 为默认值。
 */
export function loadConfig(configPath) {
  const p = configPath || defaultConfigPath()
  const errors = []
  let raw = {}
  if (existsSync(p)) {
    try {
      const parsed = parseToml(readFileSync(p, 'utf8'))
      raw = parsed.data
      errors.push(...parsed.errors)
    } catch (e) {
      errors.push(`配置文件读取失败（${e?.message || e}）`)
    }
  }
  const providers = {}
  const rawProviders = raw.providers && typeof raw.providers === 'object' ? raw.providers : {}
  for (const [name, v] of Object.entries(rawProviders)) {
    if (!v || typeof v !== 'object') continue
    providers[name] = {
      name,
      base_url: String(v.base_url || '').trim(),
      api_key: String(v.api_key || '').trim(),
      models: Array.isArray(v.models) ? v.models.map(String) : []
    }
  }
  const config = {
    default_provider: String(raw.default_provider || Object.keys(providers)[0] || '').trim(),
    default_model: String(raw.default_model || '').trim(),
    timeout_minutes: Number(raw.timeout_minutes) > 0 ? Number(raw.timeout_minutes) : 30,
    // opencode 式：max_turns 不设内置默认 —— 用户显式配置正数才生效，否则 undefined = 无硬上限
    // （到达上限不报错终止，而是禁用工具让模型总结收尾，见 agent.mjs 的 wrapUp）
    max_turns: Number(raw.max_turns) > 0 ? Math.floor(Number(raw.max_turns)) : undefined,
    providers
  }
  // CNB 云原生环境（CNB_REPO_SLUG + CNB_TOKEN 注入）：零配置注册 cnb provider。
  // baseURL 由 env 动态推导（cli/lib/cnb.mjs,与桌面 shared/cnb.ts 同口径）；
  // 只填空白 —— config.toml 里显式配置的 [providers.cnb] 值一律不覆盖；
  // 用户已配 default_provider 时尊重其选择（仍可用 -m <模型 id> 选 CNB）。
  //
  // 【#2190 / N1】models 注入口径：
  //   - 显式 [providers.cnb] 且 models 非空 → 逐字不动（不追加、不覆盖、不重排）；
  //   - 显式段缺 models 键或 models 为空 → 注入全部预置 model id（口径 = CNB_MODEL_PRESETS，
  //     随清单变化自动跟随；避免「未指定模型」）；
  //   - 用户**没有**显式 [providers.cnb]（本次新建）→ 同样注入**全部**预置 model id
  //     （CLI `-m` 可选到全部预置模型）。
  if (isCnbEnv(process.env)) {
    const base = cnbBaseURL(process.env)
    const hadExplicitCnb = !!providers.cnb
    if (!providers.cnb) providers.cnb = { name: 'cnb', base_url: '', api_key: '', models: [] }
    if (!providers.cnb.base_url) providers.cnb.base_url = base
    if (!providers.cnb.api_key) providers.cnb.api_key = String(process.env.CNB_TOKEN || '').trim()
    if (!hadExplicitCnb || providers.cnb.models.length === 0) {
      for (const id of CNB_MODEL_PRESETS.map((p) => p.model)) {
        if (!providers.cnb.models.includes(id)) providers.cnb.models.push(id)
      }
    }
    if (!config.default_provider) {
      config.default_provider = 'cnb'
      if (!config.default_model) config.default_model = CNB_MODEL_ID
    }
  }
  // 环境变量覆盖（作用于默认 provider 或凭空创建一个 env provider）。
  // 同时支持 CODER176_*（与产品名一致）与 CODER176_*（数字开头的变量名 bash 无法直接
  // 赋值，故提供这个可写形式；两种名字都可被 node 读取）。
  const envKey = firstEnv('CODER176_API_KEY', 'C176CODER_API_KEY', '176CODER_API_KEY')
  const envBase = firstEnv('CODER176_BASE_URL', 'C176CODER_BASE_URL', '176CODER_BASE_URL')
  const envModel = firstEnv('CODER176_MODEL', 'C176CODER_MODEL', '176CODER_MODEL')
  if (envModel && !config.default_model) config.default_model = envModel
  if (envBase || envKey) {
    const pname = config.default_provider || 'env'
    if (!providers[pname]) providers[pname] = { name: pname, base_url: '', api_key: '', models: [] }
    if (envBase) providers[pname].base_url = envBase
    if (envKey) providers[pname].api_key = envKey
    // 只靠环境变量运行时（无配置文件），默认 provider 指向注入的这一个
    if (!config.default_provider) config.default_provider = pname
  }
  return { config, errors, configPath: p, configExample: CONFIG_EXAMPLE }
}

/**
 * base_url 启动校验（#2197）：必须是可解析的绝对 URL，且 scheme 为 http/https。
 * 空串/未配置返回 `{ ok: false, reason: 'empty' }` —— 「没配」不是「配错」，交回入口层
 * 既有的「缺少 base_url」出口，不改既有退出码语义。
 */
function checkBaseUrl(raw) {
  const s = String(raw ?? '').trim()
  if (!s) return { ok: false, reason: 'empty' }
  let u
  try {
    u = new URL(s)
  } catch {
    return { ok: false, reason: 'unparsable' }
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, reason: 'scheme', protocol: u.protocol }
  return { ok: true }
}

/**
 * 启动阶段拦住非法 base_url（#2197）。返回空串表示放行；非空串是给用户看的配置错误文案。
 * 修前非法 base_url 要到 agent 里 fetch 才炸原始 TypeError，被归成「任务失败」退出码 1；
 * 这里在 pickProviderModel 里提前拦下，返回 { error } → 入口 failConfig → 退出码 2。
 */
function baseUrlError(provider, fallbackName) {
  const r = checkBaseUrl(provider?.base_url)
  if (r.ok || r.reason === 'empty') return ''
  const pname = provider?.name || fallbackName || '?'
  const shown = String(provider?.base_url ?? '').trim().slice(0, 80)
  const why =
    r.reason === 'scheme' ? `scheme「${r.protocol}」不是 http/https` : '不是可解析的绝对 URL（多半漏了 https://）'
  return (
    `provider「${pname}」的 base_url 非法：${why}（当前值「${shown}」）。` +
    `请在 config.toml 的 [providers.${pname}] 段把 base_url 改成完整地址（如 https://apihub.agnes-ai.com/v1），` +
    `或设置环境变量 CODER176_BASE_URL。`
  )
}

/**
 * 解析出本次运行要用的 provider + model。
 * @returns {{ provider, model } | { error: string }}
 */
export function pickProviderModel(config, modelArg) {
  const providers = config.providers || {}
  const defProviderName = config.default_provider
  const defProvider = providers[defProviderName]
  let model = String(modelArg || config.default_model || '').trim()

  if (modelArg) {
    // -m 显式指定：先在所有 provider 里找声明了该模型的，找不到则用默认 provider 兜底
    const owner = Object.values(providers).find((p) => p.models.includes(model))
    const pname = owner?.name || defProviderName
    const provider = providers[pname]
    if (!provider) return { error: '未找到可用的 provider：请先在 config.toml 配置 [providers.<name>]（运行 coder176 config init 生成模板）' }
    const bad = baseUrlError(provider, pname)
    if (bad) return { error: bad }
    return { provider, model }
  }
  if (!defProvider) {
    return { error: '未配置 provider：请在 ~/.config/coder176/config.toml 里至少配置一个 provider 段（形如 [providers.agnes]，含 base_url / api_key），或设置环境变量 CODER176_BASE_URL 与 CODER176_API_KEY' }
  }
  if (!model) model = defProvider.models[0] || ''
  if (!model) return { error: `未指定模型：请在 config.toml 设置 default_model，或运行时用 -m <modelId> 指定，或设置环境变量 CODER176_MODEL（provider「${defProviderName}」声明了 ${defProvider.models.length} 个模型）` }
  const bad = baseUrlError(defProvider, defProviderName)
  if (bad) return { error: bad }
  return { provider: defProvider, model }
}
