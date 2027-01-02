/**
 * exitcodes.mjs —— 语义化退出码（调度器按此判断结果）
 * 0 = 任务成功
 * 1 = 任务失败（模型执行失败 / provider 4xx-5xx / 工具致命错误）
 * 2 = 配置 / 认证 / 路径错误（缺 Key、Key 无效、cwd 不存在、配置文件非法）
 * 3 = 网络错误（断网、DNS 失败、连接被拒、连接超时）
 * 4 = 超时（--timeout 到期主动中止）
 */
export const EXIT_OK = 0
export const EXIT_TASK_FAILED = 1
export const EXIT_CONFIG = 2
export const EXIT_NETWORK = 3
export const EXIT_TIMEOUT = 4

/** 网络层错误码 → 识别为「网络错误」的集合（Node fetch 底层 cause.code） */
export const NETWORK_ERRNOS = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_SOCKET',
  'ERR_NETWORK' // undici 通用
])

/**
 * 把任意抛出的错误归类为退出码，并给出中文人话（不输出堆栈）。
 */
export function classifyError(e) {
  const msg = String(e?.message || e || '')
  // fetch 底层网络错误：undici 把 errno 放在 cause.code
  const code = e?.cause?.code || e?.code || ''
  if (NETWORK_ERRNOS.has(code) || /fetch failed|network|socket hang up/i.test(msg)) {
    return {
      exit: EXIT_NETWORK,
      human: `网络错误：无法连接到模型服务（${code || msg.slice(0, 80)}）。请检查网络连接、代理设置，或接口地址是否正确。`
    }
  }
  if (e?.name === 'AbortError' || e?.name === 'TimeoutError') {
    return { exit: EXIT_TIMEOUT, human: '任务超时：已到达 --timeout 时限，正在中止并清理子进程。' }
  }
  return { exit: EXIT_TASK_FAILED, human: `任务失败：${msg.slice(0, 200)}` }
}

/**
 * HTTP 状态码 → 退出码 + 中文说明（认证/配置类优先于任务失败）
 * @param {{ credentialKind?: 'api_key'|'oauth' }} [ctx] 本次请求用的凭据来源
 */
export function classifyHttp(status, bodyText, ctx = {}) {
  const detail = String(bodyText || '').slice(0, 160)
  if (status === 401 || status === 403) {
    // ISSUE #132：凭据是 OAuth 登录态时，让用户去改 api_key 是错的方向 ——
    // 唯一正确的动作是重新跑一次设备流登录（CLI 已有，不重复实现）。
    const hint =
      ctx.credentialKind === 'oauth'
        ? '登录态已过期：执行 coder176 auth login 重新登录（本端会显示代码与网址，轮询等待授权）。'
        : '请检查 config.toml 里的 api_key 或环境变量 CODER176_API_KEY；无 API Key 时也可执行 coder176 auth login 登录。'
    return { exit: EXIT_CONFIG, human: `认证失败（HTTP ${status}）：凭据无效、过期或无权限。${hint}${detail}` }
  }
  if (status === 404) {
    return { exit: EXIT_CONFIG, human: `接口地址错误（HTTP 404）：base_url 路径不存在，请确认是否漏了 /v1 等前缀。${detail}` }
  }
  if (status === 400 || status === 422) {
    return { exit: EXIT_CONFIG, human: `请求被拒绝（HTTP ${status}）：通常是模型名不存在或参数不被该端点支持，请用 -m 指定正确模型或检查配置。${detail}` }
  }
  if (status === 429) {
    return { exit: EXIT_TASK_FAILED, human: `请求被限流（HTTP 429）：配额不足或并发超限，请稍后重试。${detail}` }
  }
  if (status >= 500) {
    return { exit: EXIT_NETWORK, human: `服务端错误（HTTP ${status}）：模型服务暂时不可用，请稍后重试。${detail}` }
  }
  return { exit: EXIT_TASK_FAILED, human: `任务失败（HTTP ${status}）：${detail}` }
}
