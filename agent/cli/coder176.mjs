#!/usr/bin/env node
/**
 * coder176 CLI —— 无头一次性模式 + 交互模式
 * ==============================================================
 * 面向多智能体调度系统的无人值守自动化评审/开发任务。
 *
 * 用法：
 *   coder176 -p "提示词" [--yolo] [--cwd <目录>] [--timeout <分钟>]
 *            [--json] [-m <modelId>] [--resume <sessionId>] [--config <path>] [--verbose]
 *   coder176                # 交互模式（readline 对话）
 *   coder176 config init    # 生成配置模板
 *   coder176 auth status    # 查看认证状态
 *
 * 退出码：0 成功 / 1 任务失败 / 2 配置认证路径错误 / 3 网络错误 / 4 超时
 */
import { existsSync, statSync, writeFileSync, mkdirSync, appendFileSync, readFileSync, chmodSync, renameSync, unlinkSync } from 'node:fs'
import { resolve as resolvePath, join, isAbsolute as pathIsAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline'

import { EXIT_OK, EXIT_TASK_FAILED, EXIT_CONFIG, EXIT_NETWORK, EXIT_TIMEOUT, classifyError, classifyHttp } from './lib/exitcodes.mjs'
import { loadConfig, pickProviderModel, defaultConfigPath, configHome } from './lib/config.mjs'
import { Session, newSessionId, loadSession } from './lib/session.mjs'
import { runAgent, TimeoutError, ToolDeniedError } from './lib/agent.mjs'
import { cleanupAll, hasChildren } from './lib/proc.mjs'
import { loadAuth, clearAuth, oauthDeviceFlow, getAccessToken } from './lib/auth.mjs'
import { loadMenu, renderMenu, DEFAULT_MENU } from './lib/quickmenu.mjs'
import { doctor } from './lib/doctor.mjs'
import { startRemoteDaemon } from './lib/remotedaemon.mjs'
import { ensureCred, credPath, auditPath } from './lib/remote.mjs'
import { configHome as menuHome } from './lib/config.mjs'
import {
  PLATFORMS, PLATFORM_NAMES, TEST_MESSAGE,
  loadImNotify, setChannel, maskWebhook, imNotifyFilePath,
  notifyFanout, taskDoneMessage, validatePlatform, sendOnce
} from './lib/imnotify.mjs'

const VERSION = '0.75.3' // 与 package.json 保持一致；构建时由 scripts/build-cli.mjs 注入实版本（R6 版本漂移修复）
// 构建信息（git describe，如 v0.68.1-33-g1be06b6ee545-dirty）：源码态为空串；
// 构建时由 scripts/build-cli.mjs 注入，--version 随之带出 —— 版本号只对应一段 main 区间，
// 构建信息才对应唯一点，产物由此可回溯到精确 commit（无 git 环境构建则保持空，输出与源码态一致）。
const BUILD_INFO = ''
const ROOT = fileURLToPath(new URL('.', import.meta.url))

// ============ 参数解析 ============
// R6（monkey 轮）：parseArgs 抽到 lib/cliparse.mjs —— 本文件首行 shebang 会让
// vite-node/vitest 进程内 import 必然 SyntaxError，纯逻辑必须可测（测试 import lib 模块）。
// 此处 re-export 保持 `import { parseArgs } from './coder176.mjs'` 的旧用法可用。
import { parseArgs } from './lib/cliparse.mjs'
export { parseArgs }

const HELP = `
coder176 v${VERSION} —— 无头代码智能体（面向调度器）

用法：
  coder176 -p "提示词" [选项]        无头一次性模式（执行完即退出，绝不等待键盘输入）
  coder176                           交互模式（readline 对话）
  coder176 doctor                    环境体检（OS/架构/CPU指令集/内存/磁盘/缺件）
  coder176 remote on --relay <地址> --relay-token <口令>
                                     启动远程控制守护（让 Windows 端操控本机）
  coder176 remote                    查看远程控制状态与启动方式
  coder176 config init               生成配置模板到 ~/.config/coder176/config.toml
  coder176 auth status               查看认证状态（API key + OAuth 登录态）
  coder176 auth login [provider]     OAuth 设备流登录（其他设备浏览器完成，本端轮询）
  coder176 auth logout [provider]    清除某 provider 的 OAuth 登录态
  coder176 notify set --platform <wecom|feishu|dingtalk> --webhook <url>
                                      [--secret <SEC>] [--keyword <词>] [--enable|--disable]
                                      配置 IM 推送渠道（企微/飞书/钉钉群机器人 webhook）
  coder176 notify list               查看已配置的推送渠道（webhook 掩码显示）
  coder176 notify test [--platform <平台>]
                                      向已启用渠道（或指定渠道）发一条测试消息
  coder176 update [选项]             自升级（下载并替换当前二进制；仅升级不降级，--force/--allow-downgrade 放行回滚）
                                     --update-version / --update-base-url 覆盖版本与内网基址

无头模式选项：
  --yolo, -y            自动授权全部工具权限（文件写入、命令执行），免确认
  --cwd <目录>          指定工作目录（默认当前目录；不存在时以退出码 2 报错）
  --timeout <分钟>      硬性时限，超时主动中止并清理子进程（默认取配置，无配置 30 分钟）
  --json                结束时输出机器可读 JSON（status/tokens/durationMs/toolCalls/files）
  -m, --model <id>      指定本次使用的模型（覆盖配置里的 default_model）
  --resume <sessionId>  续跑一个已有会话
  --config <path>       使用指定的配置文件（默认 ~/.config/coder176/config.toml）
  --verbose             详细日志（工具输入输出、HTTP 状态）

退出码：0=成功  1=任务失败  2=配置/认证/路径错误  3=网络错误  4=超时

凭据（优先级 高→低）：config.toml api_key > 环境变量 CODER176_API_KEY > OAuth 登录态（auth login 后）
环境变量：CODER176_API_KEY / CODER176_BASE_URL / CODER176_MODEL（覆盖配置文件；亦可用 CODER176_* 形式）
`

// ============ 日志落盘 ============

/** 启动日志单文件上限（超过滚动为 .1，防无限增长 —— 与 cli/lib/remote.mjs 的 AUDIT_MAX_BYTES 同口径） */
const STARTUP_LOG_MAX_BYTES = 10 * 1024 * 1024

function makeLogger(sessionId, verbose) {
  const logDir = join(configHome(), 'logs')
  try { mkdirSync(logDir, { recursive: true }) } catch { /* ignore */ }
  const file = join(logDir, `${new Date().toISOString().slice(0, 10)}-${sessionId}.log`)
  const write = (level, msg) => {
    const line = `${new Date().toISOString()} [${level}] ${msg}\n`
    try {
      // 超限滚动为 .1（旧 .1 丢弃）：单文件封顶，防长任务/高频运行把磁盘写爆（与 remote-audit 同一模式）
      try {
        if (existsSync(file) && statSync(file).size > STARTUP_LOG_MAX_BYTES) {
          try { unlinkSync(file + '.1') } catch { /* ignore */ }
          renameSync(file, file + '.1')
        }
      } catch { /* 滚动失败不阻断写日志 */ }
      appendFileSync(file, line)
    } catch { /* ignore */ }
    if (verbose || level === 'ERROR') process.stderr.write(line)
  }
  return {
    info: (m) => write('INFO', m),
    warn: (m) => write('WARN', m),
    error: (m) => write('ERROR', m),
    debug: verbose ? (m) => write('DEBUG', m) : () => {},
    file
  }
}

/** 结束前统一清理：杀掉所有子进程（超时/SIGTERM/SIGINT 都走这里） */
let cleanedUp = false
function cleanup(reason, logger) {
  if (cleanedUp) return
  cleanedUp = true
  try { cleanupAll() } catch { /* ignore */ }
  logger?.warn?.(`cleanup: ${reason}${hasChildren() ? '（仍有子进程未确认退出）' : '（子进程已全部清理）'}`)
}

/**
 * Windows 下主动 process.exit() 会与 libuv 的 signal→async 唤醒句柄关闭竞态
 * （uv_async_send 命中 UV_HANDLE_CLOSING 断言，进程以 0xC0000409 崩溃且丢失退出码，
 * 调度器会把它当成"任务崩溃"而不是"正常结束/失败"）。
 * 修复：设好 exitCode 后摘掉 SIGINT/SIGTERM 监听 —— 信号句柄关闭后事件循环里
 * 不再有存活句柄，**自然排空退出**（不经过主动 exit 的竞态路径）；
 * 1 秒兜底定时器（unref）防意外挂起。
 */
function exitSoon(code) {
  process.exitCode = code
  try {
    process.removeAllListeners('SIGINT')
    process.removeAllListeners('SIGTERM')
  } catch { /* ignore */ }
  const t = setTimeout(() => process.exit(code), 1000)
  if (typeof t.unref === 'function') t.unref()
}

process.on('SIGINT', () => { cleanup('SIGINT'); exitSoon(EXIT_TIMEOUT) })
process.on('SIGTERM', () => { cleanup('SIGTERM'); exitSoon(EXIT_TIMEOUT) })
process.on('exit', () => { if (!cleanedUp) cleanup('exit') })

// ============ 主入口 ============

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.error) { failConfig(args.error) }
  if (args.help) { process.stdout.write(HELP); exitSoon(EXIT_OK); return }
  if (args.version) { process.stdout.write(`coder176 v${VERSION}${BUILD_INFO ? ` (${BUILD_INFO})` : ''}\n`); exitSoon(EXIT_OK); return }

  const subcommand = args.positional[0] || ''
  if (subcommand === 'doctor') return cmdDoctor()
  if (subcommand === 'remote') return cmdRemote(args)
  if (subcommand === 'config' && args.positional[1] === 'init') return cmdConfigInit()
  if (subcommand === 'auth') {
    const authSub = args.positional[1] || 'status'
    if (authSub === 'login') return cmdAuthLogin(args)
    if (authSub === 'logout') return cmdAuthLogout(args)
    if (authSub === 'status') return cmdAuthStatus()
  }
  if (subcommand === 'notify') {
    // coder176 notify set|list|test（R7-A IM 通知推送，CLI 侧）
    return cmdNotify(args)
  }
  if (subcommand === 'update') {
    // coder176 update [--version <v>] [--base-url <url>]  —— 自升级（重新执行安装逻辑）
    return cmdUpdate(args)
  }

  // ---- 工作目录校验（验收 C：路径不存在 → 退出码 2）----
  const cwd = resolvePath(args.cwd || process.cwd())
  if (!existsSync(cwd)) {
    failConfig(`工作目录不存在：${cwd}。请用 --cwd 指定一个已存在的目录，或先创建它。`)
  }
  if (!statSync(cwd).isDirectory()) {
    failConfig(`--cwd 指向的不是目录：${cwd}`)
  }

  // ---- 配置加载（缺文件不报错，用默认 + 环境变量；结构错误会带在 errors 里）----
  const { config, errors, configPath, configExample } = loadConfig(args.config || undefined)
  const logger = makeLogger('startup', args.verbose)
  for (const e of errors) logger.warn(`config: ${e}`)

  // ---- 认证检查（验收 C：错误密钥/缺 Key → 退出码 2；OAuth 登录态自动复用）----
  const picked = pickProviderModel(config, args.model)
  if (picked.error) failConfig(picked.error)
  const { provider, model } = picked
  const envKey = provider.api_key || firstEnv('CODER176_API_KEY', 'C176CODER_API_KEY', '176CODER_API_KEY')
  // 凭据解析：API key（配置/env）优先；否则回退 OAuth 登录态（getAccessToken 自动刷新）
  let apiKey = ''
  let credKind = ''
  if (envKey) {
    apiKey = envKey
    credKind = 'api_key'
  } else {
    const tok = await getAccessToken(provider.name, provider.base_url)
    if (tok) { apiKey = tok; credKind = 'oauth' }
  }
  if (!apiKey) {
    failConfig(
      `缺少凭据：provider「${provider.name}」没有 API Key 也没有 OAuth 登录态。\n` +
      `解决办法（任选其一）：\n` +
      `  1) 编辑 ${configPath}，在 [providers.${provider.name}] 下填 api_key = "..."（运行 coder176 config init 可生成模板）\n` +
      `  2) 设置环境变量 CODER176_API_KEY\n` +
      `  3) 执行 coder176 auth login 完成 OAuth 设备流登录`
    )
  }
  if (credKind === 'oauth') logger.debug(`using OAuth login state for provider「${provider.name}」`)
  if (!provider.base_url) {
    failConfig(`provider「${provider.name}」缺少 base_url：请在 ${configPath} 里配置接口地址（如 https://apihub.agnes-ai.com/v1），或设置环境变量 CODER176_BASE_URL`)
  }

  // ---- 会话（新建 / 续跑）----
  let session
  let history = []
  if (args.resume) {
    const r = loadSession(args.resume)
    if (r.error) failConfig(r.error)
    session = r.session
    history = r.messages
  } else {
    const id = newSessionId()
    session = new Session(id, { sessionId: id, model, provider: provider.name, cwd, startedAt: Date.now() })
  }

  const timeoutMin = Number.isFinite(args.timeout) && args.timeout > 0 ? args.timeout : config.timeout_minutes
  const deadlineMs = Date.now() + timeoutMin * 60 * 1000
  const t0 = Date.now()

  const promptText = args.prompt.join('\n')
  if (!promptText) {
    // 交互模式
    return interactiveMode({ config, provider, model, apiKey, cwd, yolo: args.yolo, verbose: args.verbose, configHome: menuHome() })
  }

  // ============ 无头一次性模式（验收 A）============
  logger.info(`session=${session.id} model=${model} provider=${provider.name} cwd=${cwd} timeout=${timeoutMin}min yolo=${args.yolo}`)
  session.message({ role: 'user', content: promptText })

  const result = {
    status: 'success',
    sessionId: session.id,
    model,
    provider: provider.name,
    tokens: { input: 0, output: 0, cached: 0 },
    durationMs: 0,
    firstTokenMs: 0,
    toolCalls: 0,
    files: [],
    answer: ''
  }

  try {
    const r = await runAgent({
      baseUrl: provider.base_url,
      apiKey,
      model,
      userText: promptText,
      history,
      ctx: {
        cwd,
        yolo: args.yolo,
        deadlineMs,
        onFileWritten: (p) => { if (!result.files.includes(p)) result.files.push(p) }
      },
      deadlineMs,
      maxTurns: config.max_turns,
      onEvent: (ev) => {
        if (ev.type === 'tool') session.tool(ev.name, ev.args, ev.result, ev.ms)
        else session.message(ev)
        logger.debug(`event: ${JSON.stringify(ev).slice(0, 300)}`)
      },
      onText: undefined // 无头模式不流式输出正文
    })
    result.tokens = r.usage
    result.toolCalls = r.toolCalls
    result.firstTokenMs = r.firstTokenMs
    result.answer = r.answer
    result.durationMs = Date.now() - t0
    session.usage({ input: r.usage.input, output: r.usage.output, cached: r.usage.cached })
    session.final({ status: 'success', durationMs: result.durationMs, toolCalls: result.toolCalls, files: result.files })
    cleanup('task-finished', logger)
    // R7-A（契约 §4）：headless 任务收尾 → IM 推送（CLI 无窗口概念，恒推）。
    // fire-and-forget：失败仅 warn，不影响任务退出码；扇出所有 enabled 渠道。
    try {
      await notifyFanout({ ...taskDoneMessage(result, promptText), warn: (m) => logger.warn(`imnotify: ${m}`) })
    } catch (e) { logger.warn(`imnotify: 推送链异常（不影响任务）：${e?.message || e}`) }
    emitResult(result, args.json)
    exitSoon(EXIT_OK)
  } catch (e) {
    result.durationMs = Date.now() - t0
    // M2：超时/失败路径也携带已累计 usage 与工具轨迹（runAgent 经 attachState 附挂），
    // 成本核账不再归零；harness 据此以最佳部分摘要收尾（done），而非一律 error。
    if (e?.usage) result.tokens = e.usage
    if (typeof e?.toolCalls === 'number') result.toolCalls = e.toolCalls
    if (Array.isArray(e?.files) && e.files.length) result.files = e.files
    let exitCode = EXIT_TASK_FAILED
    let human = ''
    if (e instanceof TimeoutError || e?.name === 'TimeoutError') {
      exitCode = EXIT_TIMEOUT
      result.status = 'timeout'
      human = `任务超时：已到达 ${timeoutMin} 分钟时限，已中止执行并清理全部子进程。已完成部分见会话记录 ${session.id}。`
      // M2：最佳部分摘要 —— 优先模型部分回复；无回复但有工具活动则总结轨迹，
      // 让 harness 对 status=timeout 走 done+摘要（仅模型零输出才由 harness 判 error）。
      const partial = String(e?.partialAnswer || '').trim()
      if (partial) {
        result.answer = partial
      } else if (result.toolCalls > 0 || result.files.length > 0) {
        const parts = [`任务超时（${timeoutMin} 分钟时限），未完成最终总结。`]
        if (result.toolCalls > 0) parts.push(`已执行 ${result.toolCalls} 次工具调用。`)
        if (result.files.length > 0) parts.push(`写入/修改文件：${result.files.slice(0, 20).join('、')}。`)
        result.answer = parts.join('')
      }
    } else if (e instanceof ToolDeniedError || e?.name === 'ToolDeniedError') {
      // ISSUE #1685（R-c）：无头无授权回调 → 工具请求被快速拒绝，任务按失败收场（退出码 1）。
      // 错误文案本身已是人话（含 --yolo 指引）；deniedTools 计数写进 --json 供调度器识别。
      exitCode = EXIT_TASK_FAILED
      result.status = 'error'
      result.deniedTools = Number(e.deniedTools) || 0
      human = e.message
    } else if (e?.httpStatus) {
      const c = classifyHttp(e.httpStatus, e.httpBody, { credentialKind: credKind })
      exitCode = c.exit
      result.status = c.exit === EXIT_CONFIG ? 'error' : c.exit === EXIT_NETWORK ? 'error' : 'error'
      human = c.human
    } else {
      const c = classifyError(e)
      exitCode = c.exit
      result.status = c.exit === EXIT_NETWORK ? 'error' : 'error'
      human = c.human
    }
    result.error = human
    // M2：非超时失败若已有模型部分回复，也保留为 answer（harness 有 answer 即 done 收尾）
    if (!result.answer && e?.partialAnswer) result.answer = String(e.partialAnswer).trim()
    logger.error(`session=${session.id} failed: ${human}`)
    session.final({ status: result.status, durationMs: result.durationMs, toolCalls: result.toolCalls, files: result.files, error: human })
    cleanup(`task-failed(${exitCode})`, logger)
    // R7-A（契约 §4）：失败也推 IM（⚠️ 任务失败：）；同 fire-and-forget。
    try {
      await notifyFanout({ ...taskDoneMessage(result, promptText), warn: (m) => logger.warn(`imnotify: ${m}`) })
    } catch (e) { logger.warn(`imnotify: 推送链异常（不影响任务）：${e?.message || e}`) }
    emitResult(result, args.json)
    exitSoon(exitCode)
  }
}

function emitResult(result, asJson) {
  if (asJson) {
    // 机器可读输出只含约定字段（answer 放正文便于调度器取摘要）
    const out = {
      status: result.status,
      sessionId: result.sessionId,
      model: result.model,
      provider: result.provider,
      tokens: result.tokens,
      durationMs: result.durationMs,
      firstTokenMs: result.firstTokenMs,
      toolCalls: result.toolCalls,
      files: result.files,
      answer: (result.answer || '').slice(0, 4000),
      ...(result.error ? { error: result.error } : {}),
      // ISSUE #1685（R-c）：无头无授权被快速拒绝时标注计数，调度器据此区分「忘加 --yolo」
      ...(result.deniedTools ? { deniedTools: result.deniedTools } : {})
    }
    process.stdout.write(JSON.stringify(out) + '\n')
  } else {
    process.stdout.write(`\n[coder176] 完成（status=${result.status}，耗时 ${(result.durationMs / 1000).toFixed(1)}s，工具调用 ${result.toolCalls} 次，会话 ${result.sessionId}）\n`)
    if (result.answer) process.stdout.write(result.answer + '\n')
    if (result.error) process.stdout.write(`[coder176] ${result.error}\n`)
  }
}

/** 配置/认证/路径类错误：打印中文人话并按退出码 2 收场（抛出以终止后续流程） */
class ConfigError extends Error {}

function failConfig(msg) {
  process.stderr.write(`[coder176] 配置/认证错误：${msg}\n`)
  throw new ConfigError(msg)
}

/**
 * 依次取第一个非空的环境变量值（config.mjs 里已有同名局部函数；这里为入口层提供，
 * 避免把 config.mjs 的私有实现再导出一份）
 */
function firstEnv(...names) {
  for (const n of names) {
    const v = String(process.env[n] || '').trim()
    if (v) return v
  }
  return ''
}

// ============ 子命令 ============

async function cmdAuthLogin(args) {
  // coder176 auth login [providerName] [--base-url <url>]
  // P2-12：--base-url 不是 cliparse 的已知 flag（lib/cliparse.mjs 归并行线维护），
  // 它与其取值会一起落入 positional —— 此前 providerName 直接取 positional[2]，
  // `auth login --base-url <url>`（文档支持的合法形态）会把登录态存进名为
  // 「--base-url」的 provider，与后续无头运行解析出的 provider 名永不匹配，
  // 导致「登录成功但运行时缺凭据退出码 2」。
  // 修复：从 positional 尾段扫描 —— 跳过 flag（含 --base-url 及其取值），
  // 取第一个非 flag token 作为 provider 名。
  let providerName = ''
  const rest = args.positional.slice(2)
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '--base-url') { i++; continue } // 连同其取值一起跳过
    if (String(rest[i]).startsWith('-')) continue // 未知 flag：不作 provider 名
    if (!providerName) providerName = rest[i]
  }
  const baseUrl = (() => {
    const i = process.argv.indexOf('--base-url')
    return i !== -1 ? String(process.argv[i + 1] || '').trim() : ''
  })()
  const { config } = loadConfig(args.config || undefined)
  const pname = providerName || config.default_provider || 'default'
  const base = baseUrl || config.providers?.[pname]?.base_url || ''
  if (!base) {
    process.stderr.write(`[coder176] 无法确定 provider「${pname}」的 base_url：请用 --base-url 指定，或在 config.toml 配置 [providers.${pname}]。\n`)
    exitSoon(EXIT_CONFIG)
    return
  }
  const entry = await oauthDeviceFlow({ providerName: pname, baseUrl: base })
  if (!entry) {
    exitSoon(EXIT_CONFIG)
    return
  }
  process.stdout.write(`已登录 provider「${pname}」（用户 ${entry.user || '未知'}）。登录态已保存，后续运行自动复用。\n`)
  // v0.57.0 修复：设备流含 fetch 轮询，此处若直接 process.exit 会触发
  // libuv UV_HANDLE_CLOSING 断言崩溃（0xC0000409，实测复现），必须走 exitSoon 自然排空。
  exitSoon(EXIT_OK)
}

function cmdAuthLogout(args) {
  const providerName = args.positional[2] || ''
  const { config } = loadConfig(args.config || undefined)
  const pname = providerName || config.default_provider || 'default'
  clearAuth(pname)
  process.stdout.write(`已清除 provider「${pname}」的 OAuth 登录态。\n`)
  exitSoon(EXIT_OK)
}

/**
 * coder176 update —— 自升级（重新执行安装逻辑，下载新版产物并替换当前二进制）。
 * 支持 --update-version / --update-base-url 覆盖（内网/回滚）。
 * 安全：仅 http/https、拒绝环回/私有地址（防 SSRF）、SHA256 校验后才替换；
 * P1-1：版本比较 —— 目标版本不高于当前版本时拒绝（防降级；默认通道 tag 与
 * package.json 版本联动前曾钉死 v0.57.0，会导致新版用户自升级即被降级），
 * 显式 --force / --allow-downgrade 才放行回滚。
 * 替换策略：下载到临时文件 → SHA256 校验 → chmod 保留执行位（P1-2）→ 重命名覆盖（原子）；
 * 当前进程被替换后继续跑完本次 update 命令（Windows 运行中 exe 不可替换时提示重启）。
 */
/**
 * 简化 semver 比较（P1-1）：返回 -1/0/1（a<b / a==b / a>b）；任一版本无法解析返回 null。
 * 支持 v 前缀、x.y.z 与 x.y.z-prerelease（release > 同版本 prerelease；prerelease 按段比较）。
 */
function compareVersions(a, b) {
  const parse = (v) => {
    const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([\w.-]+))?$/i.exec(String(v).trim())
    if (!m) return null
    return { core: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] || '' }
  }
  const pa = parse(a)
  const pb = parse(b)
  if (!pa || !pb) return null
  for (let i = 0; i < 3; i++) {
    if (pa.core[i] !== pb.core[i]) return pa.core[i] < pb.core[i] ? -1 : 1
  }
  if (!pa.pre && !pb.pre) return 0
  if (!pa.pre) return 1
  if (!pb.pre) return -1
  const sa = pa.pre.split('.')
  const sb = pb.pre.split('.')
  for (let i = 0; i < Math.max(sa.length, sb.length); i++) {
    const x = sa[i]
    const y = sb[i]
    if (x === undefined) return -1
    if (y === undefined) return 1
    const nx = /^\d+$/.test(x)
    const ny = /^\d+$/.test(y)
    if (nx && ny) { if (Number(x) !== Number(y)) return Number(x) < Number(y) ? -1 : 1 }
    else if (nx !== ny) return nx ? -1 : 1
    else if (x !== y) return x < y ? -1 : 1
  }
  return 0
}
/**
 * 检测当前 CPU 是否支持 AVX2（Linux x64 专有；其它平台/架构返回 true）。
 * 背景：bun / Node 的 modern 构建按 Haswell（2013+）编译，需 AVX2；
 * 2013 年前后的老 CPU（如 AMD A4/A6/A8 Kaveri/Richland、Intel 酷睿 2/3 代）不支持，
 * 运行会抛 `Illegal instruction`。这类机器须用 -baseline 构建（Nehalem 架构）。
 * 读 /proc/cpuinfo 的 flags 行；读不到时保守返回 true（沿用 modern，避免误降级）。
 */
function hasAVX2() {
  if (process.platform !== 'linux' || process.arch !== 'x64') return true
  try {
    const txt = readFileSync('/proc/cpuinfo', 'utf8')
    return /\bavx2\b/i.test(txt)
  } catch {
    return true // 检测不了就当支持，避免无谓降级
  }
}

async function cmdUpdate(args) {
  const isWin = process.platform === 'win32'
  // 目标版本 / 基址：优先 CLI 参数，其次环境变量，最后默认。
  // base-url 语义：默认已指向具体 release tag 目录（CNB 形态 .../releases/download/v<版本>），
  // 与 install.sh / install.ps1 的 BASE_URL 保持一致；update 在其下拼接 manifest.json 与版本产物。
  // P1-1：默认 tag 与 VERSION 常量联动（构建时由 scripts/build-cli.mjs 从 package.json 注入），
  // 不再钉死 v0.57.0 —— 此前包已 0.57.15 而通道仍指 v0.57.0，自升级即被降级。
  // ⚠️ 必须用 cnb.cool（网页域名，匿名可下）；api.cnb.cool 属业务 API 域名，下载附件会 401。
  //    且默认指向源码仓的 CLI 发版线 Release（cli-v<版本>，匿名可下；原 open-release 已不可达）。
  //    新版本发布流程：build-cli --release 产出后上传对应 tag 的 Release 附件，通道随即指向新 tag。
  const targetVersion = args.updateVersion || process.env.CODER176_UPDATE_VERSION || ''
  const baseUrl = (args.updateBaseUrl || process.env.CODER176_UPDATE_BASE_URL ||
    `https://cnb.cool/TJ-coding/Coder176/-/releases/download/cli-v${VERSION}`).replace(/\/+$/, '')
  // P1-1：--force / --allow-downgrade（cliparse 未注册这两个 flag，走 positional，不影响解析）
  const allowDowngrade = process.argv.includes('--force') || process.argv.includes('--allow-downgrade')

  // ---- 1) host 白名单校验（防 SSRF）----
  // 允许 CODER176_UPDATE_ALLOW_LOOPBACK=1 放行环回地址（仅限本地/内网验收测试用；
  // 生产调度器不应设置此变量）。默认仍拒绝环回/私有/保留地址。
  let host
  try { host = new URL(baseUrl).host.toLowerCase() } catch { failConfig(`update --update-base-url 非法 URL：${baseUrl}`); }
  const forbidden =
    host === 'localhost' || /^127\./.test(host) || host === '0.0.0.0' || host === '::1' ||
    /^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2[0-9]|3[01])\./.test(host) || /^169\.254\./.test(host)
  const allowLoopback = process.env.CODER176_UPDATE_ALLOW_LOOPBACK === '1'
  if (forbidden && !allowLoopback) failConfig(`update：BASE_URL 指向环回/私有/保留地址（${host}），出于安全拒绝（防 SSRF）。测试环境可设 CODER176_UPDATE_ALLOW_LOOPBACK=1 放行环回。`)

  // ---- 2) 取 manifest：/（最新，含 version）或 /{version}/manifest.json（指定版本）----
  const manifestUrl = targetVersion ? `${baseUrl}/${targetVersion}/manifest.json` : `${baseUrl}/manifest.json`
  let manifest
  try {
    const res = await fetch(manifestUrl, { signal: AbortSignal.timeout(15000) })
    if (!res.ok) failConfig(`update：下载 manifest 失败（HTTP ${res.status}）：${manifestUrl}`)
    manifest = await res.json()
  } catch (e) {
    // P3-7：failConfig 抛出的 ConfigError 直接重抛，不再包一层「下载 manifest 失败（Error: …）」双重文案
    if (e instanceof ConfigError) throw e
    failConfig(`update：下载 manifest 失败（${e?.message || e}）：${manifestUrl}`)
  }
  const version = targetVersion || manifest.version
  if (!version) failConfig('update：manifest 缺 version 字段')
  // CNB 的 base-url 默认已指向具体 tag 目录（如 .../download/v0.57.0），此时不再追加版本号，
  // 否则会变成 v0.57.0/0.57.0 双重路径导致 404。
  const versionRoot = (baseUrl.endsWith('/' + version) || baseUrl.endsWith('/v' + version))
    ? baseUrl
    : `${baseUrl}/${version}`

  // ---- 3) 本平台产物 ----
  const platform = isWin
    ? (process.arch === 'x64' ? 'windows-x64' : `windows-${process.arch}`)
    : (process.arch === 'x64' ? 'linux-amd64' : `linux-${process.arch}`)
  // x64 且 CPU 不支持 AVX2 → 改取 baseline 变体（与 install.sh 的检测口径一致）。
  // 否则给老 CPU（2013 年前）升级后会装上 modern 构建，一运行就 Illegal instruction。
  let art = manifest.artifacts?.[platform]
  if (!isWin && process.arch === 'x64' && !hasAVX2()) {
    const b = manifest.artifacts?.[`${platform}-baseline`]
    if (b) {
      art = b
      process.stdout.write('[coder176] update：检测到 CPU 不支持 AVX2，改用 baseline 构建\n')
    }
  }
  if (!art) failConfig(`update：manifest 中无 ${platform} 产物（可能该版本未发布此架构，或当前是开发态非 SEA 二进制）`)
  // v0.57.0（monkey R4 加固）：manifest 字段类型与路径形态校验 ——
  // file 必须是相对路径（拒绝绝对 URL / 反斜杠 / `..` 穿越 / 盘符），sha256 必须是 64 位 hex。
  // 恶意 manifest 不能借 update 把下载内容写到任意 URL 或绕过校验。
  const fileStr = typeof art.file === 'string' ? art.file : ''
  if (!fileStr || /^[a-z]+:\/\//i.test(fileStr) || fileStr.includes('..') || fileStr.includes('\\') || pathIsAbsolute(fileStr) || /^[a-z]:/i.test(fileStr)) {
    failConfig(`update：manifest 的 ${platform}.file 非法（必须是相对路径）：${JSON.stringify(art.file).slice(0, 80)}`)
  }
  const shaStr = typeof art.sha256 === 'string' ? art.sha256 : ''
  if (!/^[a-f0-9]{64}$/.test(shaStr)) {
    failConfig(`update：manifest 的 ${platform}.sha256 非法（需 64 位十六进制）`)
  }
  if (typeof version !== 'string' || !/^[\w.-]+$/.test(version)) {
    failConfig(`update：manifest 的 version 非法（仅允许字母数字.-_）：${JSON.stringify(version).slice(0, 40)}`)
  }

  // ---- 3b) 版本比较（P1-1：仅升级不降级）----
  // 目标版本不高于当前版本时拒绝（含相等），防止默认/内网通道 tag 滞后时把新版用户降级。
  // 比较放在 manifest 结构校验之后、下载之前：畸形 manifest 仍报各自的具体错误，
  // 而合法的低版本 manifest 在产生任何下载流量前即被拒绝。
  // 回滚需显式 --force / --allow-downgrade；版本形态不在 semver 范围（cmp === null）时
  // 保守放行，与历史行为一致（version 已通过上面的字符白名单校验）。
  const cmp = compareVersions(version, VERSION)
  if (cmp === 0 && !allowDowngrade) {
    process.stdout.write(`[coder176] 当前已是 v${VERSION}（目标 v${version}），无需升级。\n`)
    exitSoon(EXIT_OK)
    return
  }
  if (cmp !== null && cmp < 0) {
    if (!allowDowngrade) {
      failConfig(
        `update：目标版本 v${version} 不高于当前版本 v${VERSION}，已拒绝降级。` +
        `（确需回滚请显式加 --force 或 --allow-downgrade 重新执行）`
      )
    }
    process.stdout.write(`[coder176] 警告：目标版本 v${version} 低于当前 v${VERSION}（--force 显式回滚）。\n`)
  }

  // ---- 4) 下载 ----
  const artUrl = `${versionRoot}/${art.file}`
  let buf
  try {
    const res = await fetch(artUrl, { signal: AbortSignal.timeout(120000) })
    if (!res.ok) failConfig(`update：下载产物失败（HTTP ${res.status}）：${artUrl}`)
    buf = Buffer.from(await res.arrayBuffer())
  } catch (e) {
    if (e instanceof ConfigError) throw e // P3-7：同 manifest 处，避免双重包装
    failConfig(`update：下载产物失败（${e?.message || e}）：${artUrl}`)
  }

  // ---- 5) SHA256 校验 ----
  const { createHash } = await import('node:crypto')
  const actual = createHash('sha256').update(buf).digest('hex')
  if (actual !== String(art.sha256 || '').toLowerCase()) {
    failConfig(`update：SHA256 校验失败（期望 ${art.sha256}，实际 ${actual}）。产物可能损坏或被篡改，已拒绝升级。`)
  }
  process.stdout.write(`[coder176] SHA256 校验通过（${actual.slice(0, 16)}…）\n`)

  // ---- 6) 定位当前可执行文件 ----
  // 判定运行形态：SEA/打包二进制 → argv[1] 是二进制自身路径（非 .mjs/.js 脚本）；
  // node 脚本态 → argv[1] 是 coder176.mjs。node 脚本态绝不能碰 process.execPath（那是 node.exe）。
  const scriptPath = process.argv[1] ? resolvePath(process.argv[1]) : ''
  const isBinaryRun = scriptPath !== '' && !/\.(mjs|cjs|js)$/i.test(scriptPath)
  if (!isBinaryRun) {
    // node 运行 coder176.mjs 场景：无法替换 node 本身；提示用安装器
    process.stdout.write(
      `[coder176] 当前以 node 脚本方式运行（非二进制），无法原地替换。\n` +
      `请改用安装器升级：${baseUrl} 的 install.sh / install.ps1，或用 SEA 二进制安装后执行 coder176 update。\n`
    )
    exitSoon(EXIT_OK)
    return
  }
  const targetExe = scriptPath

  // 原子替换：写临时文件 → rename 覆盖当前 exe（Windows 运行中 exe 被占用时 rename 会失败，降级为提示）
  const tmpPath = `${targetExe}.new-${process.pid}`
  try {
    fsWriteFileSync(tmpPath, buf)
    // P1-2：writeFileSync 以默认 0644 建临时文件，rename 覆盖目标后新文件继承 0644 ——
    // Linux 上 update 成功后 `./coder176` 直接 Permission denied（自升级变砖）。
    // 替换前补执行位：优先保留原目标的 mode（stat 失败兜底 0755）。
    if (!isWin) {
      let mode = 0o755
      try { mode = statSync(targetExe).mode & 0o7777 } catch { /* 保留兜底 0755 */ }
      try { fsChmodSync(tmpPath, mode) } catch { try { fsChmodSync(tmpPath, 0o755) } catch { /* ignore */ } }
    }
    try {
      // 原子重命名覆盖
      fsRenameSync(tmpPath, targetExe)
      process.stdout.write(`[coder176] 已升级到 v${version}（${art.file}）。\n`)
      process.stdout.write(`注意：若本进程仍在运行旧二进制，请重启 coder176 使新版本生效。\n`)
      process.stdout.write(`验证：coder176 --version（应显示 v${version}）\n`)
      exitSoon(EXIT_OK)
    } catch (e) {
      // Windows 运行中 exe 不可替换：把新二进制放旁边并提示
      const altPath = targetExe.replace(/\.exe$/, `-${version}.exe`)
      try { fsRenameSync(tmpPath, altPath); } catch { /* ignore */ }
      try { fsUnlinkSync(tmpPath) } catch { /* ignore */ }
      process.stdout.write(
        `[coder176] 当前进程占用旧二进制，无法原地替换。已把新版本保存到：${altPath}\n` +
        `请关闭当前 coder176 后手动替换，或重新执行 coder176 update。\n`
      )
      exitSoon(EXIT_OK)
    }
  } finally {
    try { if (existsSync(tmpPath)) fsUnlinkSync(tmpPath) } catch { /* ignore */ }
  }
}

// fs 写/重命名/删除（update 用；主入口已有部分 fs 导入，这里补全 chmod/rename/unlink）
import { rename as fsRenameSync, unlinkSync as fsUnlinkSync, writeFileSync as fsWriteFileSync, chmodSync as fsChmodSync } from 'node:fs'

// ============ 交互模式前的子命令（update 也在此注册）============
/** doctor：环境体检（只读，不改系统） */
function cmdDoctor() {
  const r = doctor()
  process.stdout.write(r.lines.join('\n') + '\n')
  exitSoon(r.ok ? EXIT_OK : EXIT_TASK_FAILED)
}

/** remote：远程控制守护（remote on --relay host[:port] --relay-token <口令> [--allow-any]） */
function cmdRemote(args) {
  const sub = args.positional[1] || ''
  if (sub === 'off' || sub === 'status' || sub === '') {
    const cred = ensureCred(configHome())
    process.stdout.write(
      `远程控制\n` +
      `  设备 ID : ${cred.deviceId}\n` +
      `  配对 Token（exec 业务层鉴权）: ${cred.token}\n` +
      `  凭据文件: ${credPath(configHome())}\n` +
      `  审计日志: ${auditPath(configHome())}\n\n` +
      `启动守护： coder176 remote on --relay <host 或 host:port> --relay-token <中转服务口令>\n` +
      `  · --relay-token 是 relay 启动时 --token-file 文件的内容（服务级口令，连中转用）\n` +
      `  · 设备 token（上面打印）由守护自动加载，Windows 端 client 用 --token 传它\n` +
      `无人值守（放开危险命令确认）：coder176 remote on --relay <host:port> --relay-token <口令> --allow-any\n` +
      `断开：Ctrl+C（守护仅在当前终端运行）\n`
    )
    exitSoon(EXIT_OK)
    return
  }
  if (sub !== 'on') { failConfig(`remote 未知子命令：${sub}（可用：on / off / status）`) }
  const relay = args.relay || process.env.CODER176_RELAY || ''
  if (!relay) failConfig('需要 --relay <host 或 host:port>（中转服务器地址）')
  const relayToken = args.relayToken || process.env.CODER176_RELAY_TOKEN || ''
  // P1-2：服务口令必填 —— relay 校验 hello.tok == 服务口令，缺了必被拒（bad relay token）。
  if (!relayToken) failConfig('需要 --relay-token <中转服务口令>（relay 启动时 --token-file 的内容）。它与本机配对 token 是两个东西：服务口令用于连中转，配对 token 由守护自动加载、用于 exec 鉴权。')
  const [host, portStr] = relay.split(':')
  const port = Number(portStr || 8787)
  if (!host || !Number.isInteger(port) || port <= 0 || port > 65535) failConfig(`relay 地址不合法：${relay}`)
  startRemoteDaemon({ host, port, relayToken, configHome: configHome(), allowAny: args.allowAny === true })
  return
}

function cmdConfigInit() {
  const p = defaultConfigPath()
  if (existsSync(p)) {
    process.stdout.write(`配置文件已存在：${p}（如需重置请手动备份后删除）\n`)
    exitSoon(EXIT_OK)
    return
  }
  const { configExample } = loadConfig(p)
  mkdirSync(configHome(), { recursive: true })
  // P2-8：config.toml 承载 api_key（模板含该字段），非 Windows 上收紧为 0600，
  // 与 auth.json / remote-cred.json 的凭据文件口径一致（默认 0644 时多用户
  // Linux 主机上其他本地用户可读 api_key）。收口失败不阻断（个别文件系统不支持）。
  writeFileSync(p, configExample, { encoding: 'utf8', mode: 0o600 })
  if (process.platform !== 'win32') {
    try { chmodSync(p, 0o600) } catch { /* ignore */ }
  }
  process.stdout.write(`已生成配置模板：${p}\n请编辑填入 api_key（或设置环境变量 CODER176_API_KEY）。\n`)
  exitSoon(EXIT_OK)
}

function cmdAuthStatus() {
  const { config, configPath } = loadConfig(undefined)
  const lines = [`配置文件：${configPath}（${existsSync(configPath) ? '存在' : '不存在（将使用环境变量 / 默认值）'}）`]
  const providers = Object.values(config.providers || {})
  const envKey =
    !!process.env['CODER176_API_KEY'] ||
    !!process.env['C176CODER_API_KEY'] ||
    !!process.env['176CODER_API_KEY']
  for (const p of providers) {
    const oauth = loadAuth(p.name)
    const keyState = p.api_key ? '已配置' : envKey ? '（回退到环境变量）' : '未配置'
    const oauthState = oauth ? `OAuth 已登录${oauth.user ? `（${oauth.user}）` : ''}` : '未登录'
    lines.push(`provider「${p.name}」：base_url=${p.base_url || '(未设置)'} · api_key=${keyState} · oauth=${oauthState} · models=${p.models.join(', ') || '(无)'}`)
  }
  if (!providers.length) {
    lines.push('未配置任何 provider。' + (envKey ? '检测到环境变量 CODER176_API_KEY（将作为默认凭据）。' : '请运行 coder176 config init 生成模板。'))
  }
  process.stdout.write(lines.join('\n') + '\n')
  exitSoon(EXIT_OK)
}

// ============ notify 子命令（R7-A IM 通知推送，CLI 侧） ============

/**
 * coder176 notify set|list|test。
 *
 * cliparse 未注册 notify 专属 flag（--platform/--webhook/--secret/--keyword 值对会落入
 * positional），这里从 argv 尾段自行扫描 —— 与 cmdAuthLogin 的 --base-url 同一模式。
 *   coder176 notify set --platform dingtalk --webhook <url> [--secret <SEC>] [--keyword <词>] [--enable|--disable]
 *   coder176 notify list
 *   coder176 notify test [--platform <平台>]
 */
async function cmdNotify(args) {
  const sub = args.positional[1] || ''
  if (sub === 'set') return cmdNotifySet(args)
  if (sub === 'list') return cmdNotifyList()
  if (sub === 'test') return cmdNotifyTest(args)
  if (sub === '' || sub === 'help') {
    process.stdout.write(
      `coder176 notify —— IM 通知推送（企业微信 / 飞书 / 钉钉群机器人）\n\n` +
      `用法：\n` +
      `  coder176 notify set --platform <wecom|feishu|dingtalk> --webhook <url>\n` +
      `                                [--secret <SEC>]（仅钉钉加签） [--keyword <词>] [--enable|--disable]\n` +
      `  coder176 notify list           查看已配置渠道（webhook 掩码显示）\n` +
      `  coder176 notify test [--platform <平台>]  发一条测试消息（不指定平台则发所有已启用渠道）\n\n` +
      `说明：\n` +
      `  · webhook 必须是 https:// 且域名匹配平台官方域（qyapi.weixin.qq.com / open.feishu.cn / oapi.dingtalk.com）\n` +
      `  · 钉钉机器人安全设置选了「加签」时用 --secret 填 SEC 密钥；选「自定义关键词」时用 --keyword 填词\n` +
      `  · 配置存在 ~/.coder176/imnotify.json（0600）；headless 任务结束会向所有启用渠道推送「⏱ 任务完成：<摘要>」\n` +
      `  · 退出码：0 成功 / 2 配置类错误（坏输入、未配置） / 1 发送失败\n`
    )
    exitSoon(EXIT_OK)
    return
  }
  failConfig(`notify 未知子命令：${sub}（可用：set / list / test）`)
}

/** 从 argv 尾段取 flag 值（--platform x 等不是 cliparse 已知 flag，落在 positional 里） */
function notifyFlag(rest, name) {
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === name) return { value: rest[i + 1] ?? '' }
    if (rest[i] === `${name}=`) return { value: '' }
    if (rest[i].startsWith(`${name}=`)) return { value: rest[i].slice(name.length + 1) }
  }
  return null
}

function cmdNotifySet(args) {
  // positional 形态：['notify','set', ..., flag 与值交错]
  const rest = process.argv.slice(process.argv.indexOf('set') + 1)
  const platform = notifyFlag(rest, '--platform')?.value || ''
  const webhook = notifyFlag(rest, '--webhook')?.value ?? null
  const secret = notifyFlag(rest, '--secret')?.value ?? null
  const keyword = notifyFlag(rest, '--keyword')?.value ?? null
  const enable = rest.includes('--enable') || rest.includes('--on')
  const disable = rest.includes('--disable') || rest.includes('--off')

  const platErr = validatePlatform(platform)
  if (platErr) failConfig(platErr)
  if (enable && disable) failConfig('不能同时指定 --enable 和 --disable')

  const patch = {}
  if (webhook !== null) patch.webhook = String(webhook).trim()
  if (secret !== null) patch.secret = String(secret).trim()
  if (keyword !== null) patch.keyword = String(keyword).trim()
  if (enable) patch.enabled = true
  if (disable) patch.enabled = false
  if (!Object.keys(patch).length) {
    failConfig('notify set 需要至少一个变更项：--webhook <url> / --secret <SEC> / --keyword <词> / --enable / --disable')
  }

  const r = setChannel(platform, patch)
  if (!r.ok) {
    process.stderr.write(`[coder176] ${r.error}\n`)
    exitSoon(EXIT_CONFIG)
    return
  }
  const name = PLATFORM_NAMES[platform]
  process.stdout.write(
    `已保存 ${name} 渠道：${r.channel.enabled ? '启用' : '停用'} · webhook=${r.channel.webhook}` +
    (r.channel.secret ? ' · 加签密钥=已配置' : '') +
    (r.channel.keyword ? ` · 关键词=${r.channel.keyword}` : '') + `\n` +
    `存储位置：${imNotifyFilePath()}\n` +
    `试发一条：coder176 notify test --platform ${platform}\n`
  )
  exitSoon(EXIT_OK)
}

function cmdNotifyList() {
  const loaded = loadImNotify()
  if (loaded.error) {
    process.stderr.write(`[coder176] ${loaded.error}\n`)
    exitSoon(EXIT_CONFIG)
    return
  }
  const lines = [`IM 通知渠道（存储：${imNotifyFilePath()}）`]
  let any = false
  for (const plat of PLATFORMS) {
    const ch = loaded.channels[plat]
    if (!ch || !ch.webhook) { lines.push(`  ${PLATFORM_NAMES[plat]}（${plat}）：未配置`); continue }
    any = true
    lines.push(
      `  ${PLATFORM_NAMES[plat]}（${plat}）：${ch.enabled ? '✅ 启用' : '⬜ 停用'} · webhook=${maskWebhook(ch.webhook)}` +
      (ch.secret ? ' · 加签=已配置' : '') +
      (ch.keyword ? ` · 关键词=${ch.keyword}` : '')
    )
  }
  lines.push(any ? `` : `（还没有任何渠道。用 coder176 notify set --platform <平台> --webhook <url> 配置）`)
  process.stdout.write(lines.join('\n').replace(/\n$/, '') + '\n')
  exitSoon(EXIT_OK)
}

async function cmdNotifyTest(args) {
  const rest = process.argv.slice(process.argv.indexOf('test') + 1)
  const platform = notifyFlag(rest, '--platform')?.value || ''
  const loaded = loadImNotify()
  if (loaded.error) {
    process.stderr.write(`[coder176] ${loaded.error}\n`)
    exitSoon(EXIT_CONFIG)
    return
  }
  // 指定平台：只发那一家（可测未启用渠道 —— 用户配完立刻想验证，不该被 enabled 拦住）
  if (platform) {
    const platErr = validatePlatform(platform)
    if (platErr) failConfig(platErr)
    const ch = loaded.channels[platform]
    if (!ch?.webhook) {
      failConfig(`${PLATFORM_NAMES[platform]} 渠道未配置 webhook。先执行：coder176 notify set --platform ${platform} --webhook <url>`)
    }
    process.stdout.write(`正在向 ${PLATFORM_NAMES[platform]} 发送测试消息…\n`)
    const r = await sendOncePublic(platform, ch, TEST_MESSAGE)
    if (r.ok) {
      process.stdout.write(`✅ ${PLATFORM_NAMES[platform]} 测试消息已发送，去群里看看（若选了关键词/加签安全设置，请核对 --keyword / --secret）。\n`)
      exitSoon(EXIT_OK)
    } else {
      process.stderr.write(`[coder176] ${r.error}\n`)
      exitSoon(EXIT_TASK_FAILED)
    }
    return
  }
  // 未指定平台：发所有 enabled 渠道（验收 C1 配完即测的标准路径）
  const targets = PLATFORMS.filter((p) => loaded.channels[p]?.enabled && loaded.channels[p]?.webhook)
  if (!targets.length) {
    failConfig('没有任何已启用的 IM 渠道。先用 coder176 notify set --platform <平台> --webhook <url> 配置，或指定单渠道测试：coder176 notify test --platform <平台>')
  }
  let failCount = 0
  for (const p of targets) {
    process.stdout.write(`正在向 ${PLATFORM_NAMES[p]} 发送测试消息…\n`)
    const r = await sendOncePublic(p, loaded.channels[p], TEST_MESSAGE)
    if (r.ok) process.stdout.write(`✅ ${PLATFORM_NAMES[p]} 测试消息已发送。\n`)
    else { process.stderr.write(`[coder176] ${r.error}\n`); failCount++ }
  }
  exitSoon(failCount ? EXIT_TASK_FAILED : EXIT_OK)
}

/** 发送单条（测试命令直发，不走节流——用户显式点测试不该被 1s 间隔拦住） */
async function sendOncePublic(platform, ch, content) {
  return sendOnce(platform, ch, content)
}

// ============ 交互模式（基础 readline 版；无头模式才是调度器核心路径）============

function interactiveMode({ provider, model, apiKey, cwd, yolo, verbose, configHome: cfgHome }) {
  const logger = makeLogger('interactive', verbose)
  const id = newSessionId()
  const session = new Session(id, { sessionId: id, model, provider: provider.name, cwd, startedAt: Date.now(), interactive: true })
  const menuItems = loadMenu(cfgHome || defaultConfigPath().replace(/[\\/]config\.toml$/, ''))
  process.stdout.write(`coder176 交互模式 · model=${model} · cwd=${cwd} · yolo=${yolo} · 会话 ${session.id}\n输入 exit 退出；/yolo 切换自动授权；输入数字可直接执行快捷功能。\n`)
  process.stdout.write(renderMenu(menuItems) + '\n')
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  let autoYolo = yolo
  let running = false

  // v0.57.16（#98）：这里不再提供 `a`（本次全部允许）。
  // 原来的 `a` 会把 autoYolo 永久打开 —— 一次手滑 = 整个会话的 rm -rf 免检。
  // 那不叫二次确认。要全自动请显式用 --yolo 或 /yolo，那是知情声明，不是点允许的副产品。
  const askPermission = (what) => new Promise((res) => {
    rl.question(`[授权] ${what} ？(y=允许本次 / 其他=拒绝) `, (ans) => {
      const a = String(ans || '').trim().toLowerCase()
      res(a === 'y' || a === '')
    })
  })

  const oneline = () => {
    rl.question('you> ', async (line) => {
      let text = String(line || '').trim()
      if (!text) return oneline()
      if (text === 'exit' || text === 'quit') { cleanup('user-exit', logger); rl.close(); exitSoon(EXIT_OK); return }
      if (text === '/yolo') { autoYolo = !autoYolo; process.stdout.write(`yolo=${autoYolo}\n`); return oneline() }
      if (text === '/menu' || text === '/menu reload') { process.stdout.write(renderMenu(menuItems) + '\n'); return oneline() }
      if (text === '/menu edit') {
        const p = join(menuHome(), 'menu.json')
        process.stdout.write(`菜单文件：${p}\n` +
          `格式：[{ "key":"1", "title":"标题", "hint":"说明", "prompt":"给智能体的指令" }]\n` +
          `改完保存，回到这里输入 /menu reload 生效。\n`)
        return oneline()
      }
      // 纯数字 1-9（或多位数键）→ 查菜单并展开为自然语言指令
      if (/^\d+$/.test(text)) {
        const hit = menuItems.find((it) => it.key === text)
        if (hit) {
          text = hit.prompt
          process.stdout.write(`[菜单 ${hit.key}] ${hit.title}\n`)
        } else {
          process.stdout.write(`没有 ${text} 号菜单项，输入 /menu 看可用项。\n`)
          return oneline()
        }
      }
      if (running) { process.stdout.write('（上一轮还在执行中…）\n'); return oneline() }
      running = true
      session.message({ role: 'user', content: text })
      try {
        const r = await runAgent({
          baseUrl: provider.base_url,
          apiKey,
          model,
          userText: text,
          history: session.messages.slice(0, -1),
          ctx: { cwd, yolo: autoYolo, ask: askPermission, onFileWritten: () => {} },
          deadlineMs: Date.now() + 30 * 60 * 1000,
          // 交互模式不设轮次上限（opencode 式）：maxTurns 省略 = 无硬上限；
          // 调度任务（headless）才走 config.toml 的 max_turns（未配置同样是无上限）
          onEvent: (ev) => {
            if (ev.type === 'tool') { session.tool(ev.name, ev.args, ev.result, ev.ms); process.stdout.write(`  [tool] ${ev.name} → ${String(ev.result).split('\n')[0].slice(0, 120)}\n`) }
            else session.message(ev)
          },
          onText: (t) => process.stdout.write(t)
        })
        session.usage({ input: r.usage.input, output: r.usage.output, cached: r.usage.cached })
        session.final({ status: 'success', durationMs: 0, toolCalls: r.toolCalls, files: r.files })
        process.stdout.write('\n')
      } catch (e) {
        const c = classifyError(e)
        process.stdout.write(`\n[错误] ${c.human}\n`)
        logger.error(c.human)
      } finally {
        running = false
        // rl 已关闭时（stdin 提前 EOF / 管道结束 / 进程退出中）再 question 会抛
        // ERR_USE_AFTER_CLOSE 并产生一段难懂的栈；此处静默收尾即可。
        if (!rl.closed) {
          try {
            oneline()
          } catch {
            /* 忽略：终端已不可交互 */
          }
        } else {
          cleanup('stdin-closed', logger)
          exitSoon(EXIT_OK)
        }
      }
    })
  }
  oneline()
}

// v0.57.0（monkey 修复）：入口守卫 —— 此前直接 `main().catch()`，导致被 import（如测试）
// 时也会执行主流程、甚至把宿主进程 exit 掉。仅当本文件是进程入口时才启动。
import { pathToFileURL } from 'node:url'
const invokedDirectly = (() => {
  try {
    // 单文件二进制（pkg / bun 编译产物）：运行时这些标记为真，等同于「本文件即入口」，直接运行主流程。
    // 避免因 import.meta.url / argv[1] 在打包后形态不一致而误判为「被 import」导致二进制无反应。
    if (process.pkg) return true
    if (typeof globalThis !== 'undefined' && globalThis.Bun) return true
    if (!process.argv[1]) return false
    return import.meta.url === pathToFileURL(resolvePath(process.argv[1])).href
  } catch {
    return false
  }
})()
if (invokedDirectly) {
  main().catch((e) => {
    if (e instanceof ConfigError) {
      // failConfig 已打印说明；摘信号监听后按退出码 2 收场
      exitSoon(EXIT_CONFIG)
      return
    }
    process.stderr.write(`[coder176] 未预期的错误：${e?.stack || e?.message || e}\n`)
    exitSoon(EXIT_TASK_FAILED)
  })
}
