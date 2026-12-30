/**
 * agent.mjs —— coder176 ReAct 循环（无头模式核心）
 *
 * - OpenAI 兼容 /chat/completions，stream: true（拿真实首字延迟与 token 用量）；
 * - 工具调用增量累积（tool_calls delta），结果以 tool 角色回灌；
 * - 每轮检查总时限（--timeout），超时抛 TimeoutError → 入口统一清理退出码 4；
 * - usage 优先取服务端返回（stream 末包 usage / 或非流式 usage），缺失时按字符估算；
 * - ISSUE #1685（R-c）：无头无授权回调（无 --yolo 且 ctx 无 ask）时，需授权的工具请求
 *   快速拒绝 → 抛 ToolDeniedError → 入口按任务失败收场（退出码 1），不再回灌模型空转到超时。
 */
import { executeTool, TOOL_SCHEMAS, PERMISSION_TOOLS } from './tools.mjs'
import { repairHistory } from './session.mjs'
import { envFacts, environmentSection, probeToolchain } from './env.mjs'

export class TimeoutError extends Error {
  constructor() {
    super('任务超时')
    this.name = 'TimeoutError'
  }
}

/**
 * ISSUE #1685（R-c）：无头无授权回调时的工具快速拒绝。
 *
 * 根因：无头（-p/--json）不带 --yolo 时 ctx 没有 ask 回调。需授权的工具被 executeTool
 * 拒绝后，旧实现把「ERROR: 用户未授权…」当作工具结果回灌模型，模型一轮轮重试，
 * 任务空转到 --timeout（默认 30 分钟）或被调度器外部超时杀掉 —— 表现为「卡死」而非明确报错。
 *
 * 修复：runAgent 在「无 yolo 且无 ask」时遇到需授权工具（PERMISSION_TOOLS）当场拒绝并留痕，
 * 本轮处理完即抛本错误让整个任务快速失败（退出码 1 + 人话提示），不再向模型请求下一轮。
 * deniedTools 随错误携带，入口写进 --json 输出供调度器区分「忘加 --yolo」与其它失败。
 */
export class ToolDeniedError extends Error {
  constructor(message, deniedTools = 0) {
    super(message)
    this.name = 'ToolDeniedError'
    this.deniedTools = deniedTools
  }
}

const BASE_SYSTEM_PROMPT =
  'You are coder176, a coding agent running headless on the user\'s machine, invoked by a scheduler. ' +
  'You complete the task autonomously using these tools:\n' +
  '1) file_read — read a file (relative to the working directory).\n' +
  '2) file_write — create/overwrite a file (atomic).\n' +
  '3) file_edit — replace an exact old_string with new_string.\n' +
  '4) grep — search file contents for a regex.\n' +
  '5) run_command — run a shell command (build, test, git, etc.).\n' +
  'RULES:\n' +
  '- Finish the task fully, then output a concise summary of what was done and which files were produced.\n' +
  '- If something required is missing and cannot be discovered from the workspace, say so plainly in the final answer; do NOT invent it.\n' +
  '- Do not ask questions — no human is watching. Make reasonable decisions and record them in the final answer.\n' +
  '- Prefer file_edit for targeted changes; verify with run_command when applicable (e.g. run tests).\n' +
  '- Never claim a task is done if it is not.'

/**
 * 轮次上限的"收尾轮"指令（opencode 式软停止）。
 * config.toml 配置了 max_turns 且轮次用尽时：不再静默截断，而是注入这条消息并
 * 不下发 tools，让模型以纯文本总结「已完成 / 未完成 / 下一步」。
 */
const MAX_TURNS_WRAPUP_PROMPT =
  'The configured maximum number of turns for this task has been reached. ' +
  'Respond with text only (no tool calls): summarize 1) what was accomplished (files touched), ' +
  '2) what remains unfinished, 3) recommended next steps.'

/** 粗略 token 估算（服务端没给 usage 时的兜底）。入参为字符数或任意文本 */
function estimateTokens(text) {
  const len = typeof text === 'number' ? text : String(text || '').length
  return Math.ceil(len / 4)
}

// ============ PLE 可靠性增强（M3 重试 / M4-lite 上下文裁剪）============
// 参考官方 sample_submissions/node-protocol/serve.mjs 的 RETRY_WAITS / CONTEXT_FULL /
// CUT_KEEP 口径。这些是模型调用层的通用增强，本地/relay 两模式同样受益；
// 工具层（tools.mjs 本地分支）行为不受影响。
/** M3：瞬时错误（429/408/409/5xx/网络/断流）退避重试等待秒数，5s 起、上限 2min、最多 5 次 */
const RETRY_WAITS_SEC = [5, 15, 30, 60, 120]
const MAX_RETRIES = RETRY_WAITS_SEC.length
/** M4-lite：上下文溢出时旧工具输出保留的前缀字符数（node-protocol CUT_KEEP 口径） */
const CUT_KEEP = 1000
/** M4-lite / D8：判定「上下文窗口已满」的 400 错误文案（不区分大小写）。
 *  node-protocol CONTEXT_FULL 基础上扩覆盖实测网关文案（D8）：
 *  "Range of input length should be …"（invalid_parameter_error）、input too long、
 *  reduce the length、too many tokens、context_length_exceeded 等。命中即走裁一次+重试。 */
const CONTEXT_FULL =
  /context.?(length|window)|context_length_exceeded|prompt is too long|maximum prompt length|maximum context|range of input length|input too long|input length|reduce the length|too many tokens|exceed[^.]{0,40}(token|context)/i
/** D9：判定「模型拒绝图像输入」的 400 文案（image/vision/multimodal + 不支持语义）。
 *  命中且本请求确实带了图像时 → 降级为文本占位、不再附该图、任务继续（不重试该 400）。 */
const VISION_REJECT =
  /(?:image|vision|multimodal|image_url)[\s\S]{0,80}?(?:not support|unsupported|not supported|not allowed|invalid|cannot|can't|unable|reject|does not)|(?:not support|unsupported|not supported|not allowed|invalid|cannot|unable|reject|does not)[\s\S]{0,80}?(?:image|vision|multimodal|image_url)/i
/** 收尾摘要指令（上下文裁剪后仍溢出 → 禁用工具做总结，done 收场） */
const CONTEXT_WRAPUP_PROMPT =
  'The conversation no longer fits the model context window. Respond with text only (no tool calls): ' +
  'summarize 1) what was accomplished (files touched), 2) what remains unfinished, 3) recommended next steps.'

/**
 * M4-lite：把较早一半的长工具输出裁到前 CUT_KEEP 字符（node-protocol shorten 口径）。
 * 只裁 role:'tool' 且内容 > 2*CUT_KEEP 的消息；取较早的一半裁切，保留最近的一半完整。
 * @returns {boolean} 是否裁切了至少一条（无可裁则 false，调用方据此走收尾）
 */
function shortenToolOutputs(messages) {
  const long = []
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i]
    if (m.role === 'tool' && typeof m.content === 'string' && m.content.length > 2 * CUT_KEEP) long.push(i)
  }
  if (!long.length) return false
  const cut = long.slice(0, Math.max(1, Math.floor(long.length / 2)))
  for (const i of cut) {
    messages[i].content = messages[i].content.slice(0, CUT_KEEP) + '\n[... cut to save context; run the tool again if needed]'
  }
  return true
}

/** 可重试的瞬时错误标记（M3）；非重试错误（400/401/403/404 等）不带此标记 */
function retryableError(message, cause) {
  const e = new Error(message)
  e.retryable = true
  if (cause) e.cause = cause
  return e
}

/** 重试退避小睡。注意：定时器**不能 unref** —— 重试等待期间往往没有其它 ref 句柄
 * （上一个请求已结束），unref 会让事件循环排空、进程在等待中提前退出（丢失重试）。 */
function sleepMs(ms) {
  return new Promise((res) => {
    setTimeout(res, Math.max(0, ms))
  })
}

/**
 * ISSUE #104：拼系统提示词 —— 基础段 + 环境事实段。
 *
 * 与桌面端不同，这里**现探**而不是只复用：CLI 是无人看守的一次性任务，首字延迟
 * 不敏感，多拿一份工具链版本号划算（桌面每次点发送都在等，现探就是伤害）。
 * 1.5s 水位兜底：探测再慢也不让任务卡在这里，超时按「探不到」处理。
 */
const ENV_WAIT_MS = 1500

async function buildSystemPrompt(cwd) {
  let timer = null
  const timeout = new Promise((res) => {
    timer = setTimeout(() => res(null), ENV_WAIT_MS)
  })
  const snap = await Promise.race([probeToolchain(), timeout])
  if (timer) clearTimeout(timer)
  const base = `${BASE_SYSTEM_PROMPT}\n${environmentSection(envFacts(cwd, snap))}`
  // PLE 参赛版：harness 经 CODER176_SYSTEM_NOTE 追加工程任务注记（工具作用于任务容器、
  // 无网、交付物位置、结束回总结）。未设置该 env 时系统提示词与原版逐字一致。
  const note = String(process.env.CODER176_SYSTEM_NOTE || '').trim()
  return note ? `${base}\n${note}` : base
}

/**
 * 跑一轮 agent 任务。
 * @param {object} opts
 * @param {string} opts.baseUrl    OpenAI 兼容端点（含 /v1）
 * @param {string} opts.apiKey
 * @param {string} opts.model
 * @param {string} opts.userText   用户任务（-p）
 * @param {Array}  opts.history    resume 时回灌的历史（可能为空）
 * @param {object} opts.ctx        { cwd, yolo, ask?, onFileWritten? }
 * @param {number} opts.deadlineMs 总时限（Date.now() 毫秒值）
 * @param {number} [opts.maxTurns] 轮次上限（undefined = 无硬上限；到限后自动总结收尾）
 * @param {(ev: object) => void} opts.onEvent 会话记录回调（message/usage/tool）
 * @param {(chunk: string) => void} [opts.onText] 流式文本输出（交互模式）
 * @returns {Promise<{ status:'success'|'error', answer:string, usage:{input,output,cached}, toolCalls:number, files:string[], firstTokenMs:number, error?:string }>}
 */
export async function runAgent(opts) {
  const { baseUrl, apiKey, model, userText, history = [], ctx, deadlineMs, maxTurns, onEvent, onText } = opts
  const systemPrompt = await buildSystemPrompt(ctx?.cwd)
  const messages = [
    { role: 'system', content: systemPrompt },
    // resume 历史修复成合法序列（session 记录里的 type 等元数据同时剔除）。
    // R2（monkey R2 修复）+ ISSUE #26：loadSession 已修过一道，这里再修一道 ——
    // history 也可能来自其它调用方（交互模式的 session.messages、IPC、外部集成），
    // 不可信输入一律不投毒请求体：非法 role、配对坏掉的 tool_calls、孤儿 tool 行，
    // 上游一律 400，而 classifyHttp(400) 会误导成「模型名不存在」。
    ...repairHistory(history),
    { role: 'user', content: userText }
  ]
  const usage = { input: 0, output: 0, cached: 0 }
  let toolCalls = 0
  let deniedTools = 0 // ISSUE #1685（R-c）：无头无授权回调被快速拒绝的工具请求数
  const files = []
  let firstTokenMs = 0
  let answer = ''
  let lastError = ''
  // M2：当前 attempt 的流式部分文本（增量累加，O(n)），超时/失败时作为最佳部分摘要候选
  let streamPartial = ''
  // M4-lite：本任务是否已做过上下文裁剪（只裁一次，再溢出走收尾）
  let contextTrimmed = false
  // M2：当前 attempt 已计但尚未并入全局 usage 的用量；超时/失败时一并附挂，避免首轮流式超时丢账
  let inflightUsage = { input: 0, output: 0, cached: 0 }
  const chatUrl = `${baseUrl.replace(/\/+$/, '')}/chat/completions`
  // D7：files 接真实来源 —— 拦截 onFileWritten 登记写入文件（同时保留调用方原回调），
  // 使 attachState / activitySummary / 返回值里的 files 不再是恒空的死数组。
  // D9：visionQueue 收集 file_read 登记的待附图像；visionRejected 一旦置位不再附图。
  const toolCtx = {
    ...ctx,
    visionQueue: [],
    visionRejected: false,
    onFileWritten: (p) => { if (!files.includes(p)) files.push(p); ctx?.onFileWritten?.(p) }
  }

  // M2：把已累计的 usage/工具轨迹/部分摘要附到错误上，入口据此在超时/失败路径仍输出
  // 用量与最佳部分摘要（而非 tokens=0、answer=''）。
  const attachState = (e) => {
    const u = {
      input: usage.input + inflightUsage.input,
      output: usage.output + inflightUsage.output,
      cached: usage.cached + inflightUsage.cached
    }
    // 服务端尚未来得及回 usage（如首 chunk 后静默超时）→ 按请求 + 部分输出估算，核账不归零
    if (u.input === 0 && u.output === 0 && u.cached === 0) {
      const reqChars = messages.reduce((n, m) => n + String(m.content || '').length, 0)
      u.input = estimateTokens(reqChars)
      u.output = estimateTokens(streamPartial.length)
    }
    e.usage = u
    e.toolCalls = toolCalls
    e.files = [...files]
    e.partialAnswer = (streamPartial.trim() ? streamPartial : answer) || ''
    return e
  }
  const checkDeadline = () => {
    if (Date.now() > deadlineMs) throw attachState(new TimeoutError())
  }
  // 上下文裁剪后仍溢出 / 收尾时的活动摘要（无模型回复也能给出已完成部分）
  const activitySummary = () => {
    const parts = []
    if (toolCalls > 0) parts.push(`已执行 ${toolCalls} 次工具调用`)
    if (files.length) parts.push(`写入/修改文件：${files.slice(0, 20).join('、')}`)
    if (answer.trim()) parts.push(`最近的模型回复：${answer.slice(0, 1500)}`)
    return parts.length ? `任务未完成（上下文超限）。${parts.join('；')}。` : ''
  }
  // M4 收尾：禁用工具的一次性总结调用（裁剪后的历史可能已能放下）；失败回落活动摘要
  const wrapUpSummary = async () => {
    try {
      const res = await fetch(chatUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ model, stream: true, messages: [...messages, { role: 'user', content: CONTEXT_WRAPUP_PROMPT }] }),
        signal: abortBefore(deadlineMs)
      })
      if (!res.ok || !res.body) return ''
      const reader = res.body.getReader()
      const dec = new TextDecoder()
      let buf = '', text = ''
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buf += dec.decode(value, { stream: true })
        const ls = buf.split('\n'); buf = ls.pop() || ''
        for (const l of ls) {
          const t = l.trim(); if (!t.startsWith('data:')) continue
          const d = t.slice(5).trim(); if (d === '[DONE]') continue
          let j; try { j = JSON.parse(d) } catch { continue }
          // D7：收尾调用的 usage 也计入终值（低成本，避免这部分核账遗漏）
          const u = j.usage
          if (u && (u.prompt_tokens || u.completion_tokens)) {
            usage.input += Number(u.prompt_tokens) || 0
            usage.output += Number(u.completion_tokens) || 0
            usage.cached += Number(u.prompt_tokens_details?.cached_tokens) || 0
          }
          const c = j.choices?.[0]?.delta?.content
          if (c) text += c
        }
      }
      return text
    } catch { return '' }
  }

  // opencode 式轮次上限：maxTurns 为 undefined（未配置）时无硬上限；
  // 配了上限时允许跑到 maxTurns + 1 —— 最后一轮是"收尾轮"（禁用工具做总结）。
  for (let turn = 0; maxTurns === undefined || turn < maxTurns + 1; turn++) {
    const wrapUp = maxTurns !== undefined && turn === maxTurns
    if (wrapUp) messages.push({ role: 'user', content: MAX_TURNS_WRAPUP_PROMPT })
    checkDeadline()

    // ---- 模型调用 + SSE 解析（M3 退避重试 / M4-lite 上下文裁剪）----
    // 重试丢弃本 attempt 的 partial（contentParts/toolCallAcc 为 attempt 局部，
    // 成功前不 push 进 messages），避免毒化历史。usage 按 attempt 局部累计，
    // 仅成功 attempt 并入全局 usage；失败 attempt 的 usage 被丢弃 —— 这是**少计口径**：
    // 失败重试的瞬时请求不计账（避免重复计账），代价是少量低报，属有意取舍。
    let content = ''
    let toolCallsThisTurn = []
    let attempt = 0
    let forceWrapUp = false
    while (true) {
      checkDeadline()
      const t0 = Date.now()
      inflightUsage = { input: 0, output: 0, cached: 0 }
      let turnHadUsage = false
      let sawValidData = false
      let finishReason = null
      let sawDone = false
      const contentParts = []
      const toolCallAcc = []
      streamPartial = ''
      try {
        let res
        try {
          res = await fetch(chatUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
            body: JSON.stringify({
              model,
              stream: true,
              messages,
              // 收尾轮不下发工具（等价 opencode 的 toolChoice:'none'）—— 模型只能以文本收尾
              ...(wrapUp ? {} : { tools: TOOL_SCHEMAS, tool_choice: 'auto' })
            }),
            signal: abortBefore(deadlineMs)
          })
        } catch (e) {
          // D1：连接期 abort 的 TimeoutError 也必须附状态（usage/工具轨迹/部分摘要），
          // 否则 harness 误判零输出走 error、eval 误判 not-started。
          if (e instanceof TimeoutError || e?.name === 'TimeoutError') throw attachState(e)
          if (Date.now() > deadlineMs) throw attachState(new TimeoutError())
          // fetch 网络错误（连接失败/重置等）→ 可重试
          throw retryableError(`模型网络错误：${e?.message || e}`, e)
        }
        if (!res.ok) {
          const text = await res.text().catch(() => '')
          // M4-lite：400 且文案表明上下文已满 → 特殊标记（裁剪重试路径）
          if (res.status === 400 && CONTEXT_FULL.test(text)) {
            const e = new Error(`HTTP 400 ${res.statusText} · ${text.slice(0, 200)}`)
            e.httpStatus = 400; e.httpBody = text; e.contextFull = true
            throw e
          }
          // D9：400 且本请求确实带了图像且文案表明拒绝图像 → 降级标记（不重试该 400）
          const hasImages = messages.some((m) => Array.isArray(m.content) && m.content.some((c) => c.type === 'image_url'))
          if (res.status === 400 && hasImages && VISION_REJECT.test(text)) {
            const e = new Error(`HTTP 400 ${res.statusText} · ${text.slice(0, 200)}`)
            e.httpStatus = 400; e.httpBody = text; e.visionReject = true
            throw e
          }
          const err = new Error(`HTTP ${res.status} ${res.statusText} · ${text.slice(0, 200)}`)
          err.httpStatus = res.status
          err.httpBody = text
          // M3：429/408/409/5xx 可重试；其余 4xx（含 400）不重试
          err.retryable = [408, 409, 429].includes(res.status) || res.status >= 500
          throw err
        }
        if (!res.body) throw retryableError('模型服务返回空响应体')

        // 解析 SSE 流
        const reader = res.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''
        try {
          while (true) {
            let chunk
            try {
              chunk = await reader.read()
            } catch (e) {
              if (Date.now() > deadlineMs) throw attachState(new TimeoutError())
              throw retryableError(`模型流读取中断：${e?.message || e}`, e)
            }
            if (chunk.done) break
            checkDeadline()
            buffer += decoder.decode(chunk.value, { stream: true })
            const lines = buffer.split('\n')
            buffer = lines.pop() || ''
            for (const line of lines) {
              const t = line.trim()
              if (!t.startsWith('data:')) continue
              const data = t.slice(5).trim()
              if (data === '[DONE]') { sawDone = true; continue }
              let json
              try { json = JSON.parse(data) } catch { continue }
              sawValidData = true
              // M3：流内 error 帧 —— 上下文溢出走 M4；明确 bad-request 不重试，其余可重试
              if (json.error) {
                const etxt = JSON.stringify(json.error).slice(0, 300)
                if (CONTEXT_FULL.test(etxt)) {
                  const e = new Error(`model: ${etxt}`); e.contextFull = true; throw e
                }
                const code = Number(json.error.code)
                const type = json.error.type
                const bad = (code >= 400 && code < 500 && ![408, 409, 429].includes(code))
                  || ['invalid_request_error', 'context_length_exceeded', 'invalid_value', 'invalid_prompt'].includes(type)
                const e = new Error(`model: ${etxt}`)
                e.retryable = !bad
                throw e
              }
              // usage（OpenAI 兼容流式在最后一个 chunk 或 options 里带 usage）
              // M6（monkey6）：数值强制收敛 —— Number() 收敛，避免脏字符串拼进用量。
              const u = json.usage
              if (u && (u.prompt_tokens || u.completion_tokens)) {
                turnHadUsage = true
                inflightUsage.input += Number(u.prompt_tokens) || 0
                inflightUsage.output += Number(u.completion_tokens) || 0
                inflightUsage.cached += Number(u.prompt_tokens_details?.cached_tokens) || 0
              }
              const choice = json.choices?.[0]
              if (choice?.finish_reason) finishReason = choice.finish_reason
              const delta = choice?.delta
              if (!delta) continue
              if (!firstTokenMs && (delta.content || delta.tool_calls)) {
                firstTokenMs = Date.now() - t0
              }
              if (delta.content) {
                contentParts.push(delta.content)
                streamPartial += delta.content // M2：增量累加部分文本
                onText?.(delta.content)
              }
              if (delta.tool_calls) {
                for (const tc of delta.tool_calls) {
                  // M6（monkey6）：index 钳制 —— 合法 index 只在当前轮工具数附近，钳到 [0,999)。
                  const idx = typeof tc.index === 'number' && Number.isInteger(tc.index) && tc.index >= 0 && tc.index < 1000
                    ? tc.index
                    : toolCallAcc.length
                  if (!toolCallAcc[idx]) toolCallAcc[idx] = { id: '', type: 'function', function: { name: '', arguments: '' } }
                  if (tc.id) toolCallAcc[idx].id = tc.id
                  if (tc.function?.name) toolCallAcc[idx].function.name += tc.function.name
                  if (tc.function?.arguments) toolCallAcc[idx].function.arguments += tc.function.arguments
                }
              }
            }
          }
        } finally {
          // abort 时 reader.cancel() 返回的 promise 会以 abort reason 拒绝；
          // try/catch 只接同步抛出，必须显式 .catch，否则未处理拒绝会把进程打成 exit 1。
          try { const c = reader.cancel?.(); if (c && typeof c.catch === 'function') c.catch(() => {}) } catch { /* ignore */ }
        }

        // M6：整条流没有任何可解析 data 行 → 可重试（瞬时垃圾流）
        if (!sawValidData) throw retryableError('模型服务返回了无法解析的流式响应（HTTP 200 但无有效 SSE data 行）')
        // M3：流在 finish_reason / [DONE] 前中断 → 丢弃 partial 重试
        if (finishReason == null && !sawDone) throw retryableError('模型流在 finish_reason 前中断（断流）')

        // 成功 attempt：usage 并入全局（服务端没给则按字符估算，有真实值绝不混入估算）
        if (turnHadUsage) {
          usage.input += inflightUsage.input
          usage.output += inflightUsage.output
          usage.cached += inflightUsage.cached
        } else {
          const reqChars = messages.reduce((n, m) => n + String(m.content || '').length, 0)
          usage.input += estimateTokens(reqChars)
          const outChars = contentParts.join('').length + toolCallAcc.reduce((n, t) => n + (t.function?.arguments?.length || 0), 0)
          usage.output += estimateTokens(outChars)
        }
        inflightUsage = { input: 0, output: 0, cached: 0 } // 已并入全局，避免超时附挂时重复计账
        content = contentParts.join('')
        toolCallsThisTurn = toolCallAcc.filter(Boolean)
        break // 退出重试循环
      } catch (e) {
        // D1：任何超时路径都附状态（即便上游已附，重附亦幂等，确保 usage/轨迹/摘要不丢）
        if (e instanceof TimeoutError || e?.name === 'TimeoutError') throw attachState(e)
        if (Date.now() > deadlineMs) throw attachState(new TimeoutError())
        // D9：模型拒绝图像 → 降级为文本占位、不再附该图、任务继续（不重试该 400、不计重试次数）
        if (e.visionReject) {
          toolCtx.visionRejected = true
          toolCtx.visionQueue.length = 0
          for (const m of messages) {
            if (Array.isArray(m.content) && m.content.some((c) => c.type === 'image_url')) {
              const txt = m.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n')
              m.content = (txt ? txt + '\n' : '') + '[Images omitted: this model rejected image input; continue with text.]'
            }
          }
          onEvent?.({ type: 'message', role: 'system', content: 'model rejected image input; degrading to text placeholder' })
          continue // 去图后重发（降级，非 M3 重试）
        }
        // M4-lite：上下文溢出 → 裁剪一次重试；已裁过仍溢出 → 收尾摘要（done）
        if (e.contextFull) {
          if (!contextTrimmed && shortenToolOutputs(messages)) {
            contextTrimmed = true
            onEvent?.({ type: 'message', role: 'system', content: 'context full: cut older long tool outputs to save context' })
            continue // 裁剪后立即重试（不计入 M3 重试次数）
          }
          forceWrapUp = true
          break
        }
        // M3：可重试且未超次数 → 退避后重试（丢弃本 attempt partial）
        if (e.retryable && attempt < MAX_RETRIES) {
          const remainMs = deadlineMs - Date.now()
          if (remainMs <= 0) throw attachState(new TimeoutError())
          const waitMs = Math.min(RETRY_WAITS_SEC[attempt] * 1000, Math.max(0, remainMs - 1000))
          onEvent?.({ type: 'message', role: 'system', content: `model call failed (${String(e.message).slice(0, 160)}); retry ${attempt + 1}/${MAX_RETRIES} in ${Math.round(waitMs / 1000)}s` })
          await sleepMs(waitMs)
          attempt++
          continue
        }
        // 不可重试 / 重试耗尽 → 附状态上抛（入口归类退出码）
        throw attachState(e)
      }
    }

    // M4-lite：裁剪后仍溢出 → 禁用工具收尾总结，done 收场
    if (forceWrapUp) {
      const sum = await wrapUpSummary()
      answer = (sum && sum.trim()) ? sum : (answer || activitySummary())
      onEvent?.({ type: 'message', role: 'assistant', content: answer, wrappedUp: true })
      break
    }

    if (!toolCallsThisTurn.length || wrapUp) {
      // 最终回答（收尾轮即使模型仍返回 tool_calls 也按文本收尾：不执行、不回灌，
      // 避免悬空 tool_calls 毒化会话 —— 等价 opencode 的 "tools are disabled" 拒绝）
      answer = content
      onEvent?.({ type: 'message', role: 'assistant', content, ...(wrapUp ? { wrappedUp: true } : {}) })
      break
    }

    // 有工具调用：登记 assistant 消息并执行
    const assistantMsg = { role: 'assistant', content, tool_calls: toolCallsThisTurn }
    messages.push(assistantMsg)
    onEvent?.({ type: 'message', role: 'assistant', content, tool_calls: toolCallsThisTurn })

    // ISSUE #1685（R-c）：无头且无授权回调（未开 --yolo、ctx 无 ask）时，需授权的工具
    // 不再把「未授权」当工具结果回灌模型任其一轮轮重试（那会空转到 --timeout / 外部杀掉，
    // 调度器看到的是「卡死」）。这里当场拒绝并留痕，本轮结束后立即让整个任务快速失败
    // （退出码 1 + 人话提示）。只读工具（file_read/grep/glob）不在 PERMISSION_TOOLS，照常执行。
    const headlessNoAuth = !ctx?.yolo && !ctx?.ask
    const deniedNames = []
    for (const tc of toolCallsThisTurn) {
      checkDeadline()
      const name = tc.function?.name || ''
      let parsed = {}
      try { parsed = tc.function?.arguments ? JSON.parse(tc.function.arguments) : {} } catch { parsed = {} }
      if (headlessNoAuth && PERMISSION_TOOLS.has(name)) {
        deniedTools++
        deniedNames.push(name)
        const denied = `ERROR: 无授权回调，已拒绝执行 ${name}（无头模式未开 --yolo，该工具需要授权）。`
        // 留痕到会话（tool 事件），便于排障时看到「哪个工具因无授权被拒」
        onEvent?.({ type: 'tool', name, args: parsed, result: denied, ms: 0, denied: true })
        messages.push({ role: 'tool', tool_call_id: tc.id || `denied${deniedTools}`, content: denied })
        continue
      }
      const tTool = Date.now()
      const result = await executeTool(name, parsed, toolCtx)
      toolCalls++
      onEvent?.({ type: 'tool', name, args: parsed, result: String(result).slice(0, 2000), ms: Date.now() - tTool })
      const toolMsg = { role: 'tool', tool_call_id: tc.id || `c${toolCalls}`, content: result }
      messages.push(toolMsg)
      onEvent?.({ type: 'message', role: 'tool', content: result, tool_call_id: tc.id || `c${toolCalls}` })
    }
    // 快速拒绝：本轮只要有工具因「无授权回调」被拒，立即抛错收尾，不再回灌模型进入下一轮。
    // deniedTools 随错误携带，入口写进 --json，供调度器区分「忘加 --yolo」与其它失败。
    if (deniedTools > 0) {
      throw attachState(new ToolDeniedError(
        `无授权回调，已拒绝执行：无头模式未开 --yolo 且未提供授权回调（ask），${deniedTools} 个需授权工具请求被拒（${deniedNames.join('、')}）。` +
        `任务已快速失败。无人值守请加 --yolo 自动授权全部工具，或改用交互模式人工确认。`,
        deniedTools
      ))
    }

    // D9：把本轮 file_read 登记的图像附在工具结果之后，供下一轮请求看到。
    // 选择「紧随的 user 消息」而非塞进 role:tool —— OpenAI 兼容网关对 tool 消息的
    // image_url 支持不一致，user 消息的多模态 content 数组是最广泛支持的惯例。
    // 附后清空队列；单图 8MB / 本轮总量 16MB 已在 file_read 登记时钳制。
    if (!toolCtx.visionRejected && toolCtx.visionQueue.length) {
      const imgs = toolCtx.visionQueue.splice(0)
      const content = [{ type: 'text', text: `Images returned by the preceding tool results (${imgs.map((i) => i.path).join(', ')}):` }]
      for (const im of imgs) content.push({ type: 'image_url', image_url: { url: `data:${im.mime};base64,${im.base64}` } })
      messages.push({ role: 'user', content })
    }
  }

  return { status: 'success', answer, usage, toolCalls, files, firstTokenMs, error: lastError }
}

/** 生成一个在 deadline 自动 abort 的 AbortSignal（fetch 用） */
function abortBefore(deadlineMs) {
  const remaining = Math.max(1000, deadlineMs - Date.now())
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(new TimeoutError()), remaining)
  // 不阻塞进程退出
  if (typeof timer.unref === 'function') timer.unref()
  return ctrl.signal
}
