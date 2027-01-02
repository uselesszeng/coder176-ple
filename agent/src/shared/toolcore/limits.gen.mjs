// ⚠ 生成文件，勿手改 —— 改 src/shared/toolcore/limits.ts 后跑 `npm run gen:toolcore`
// 生成器：scripts/gen-toolcore.mjs（用 TS 编译器 API 剥类型，逻辑逐字保留）
// ============ 工具限额（两端唯一真值）============
// 背景（ISSUE #100）：读多少、写多大、超时多久、结果截断到多少 ——
// 这些数字此前桌面端与 CLI 各写一份，数值还不一样（桌面 MAX=50KB / MAX_FILE=8MB，
// CLI MAX_READ_BYTES=200KB / MAX_WRITE_BYTES=10MB）。
// 在这里定一组，两端引用；差别用**调用方显式传参**表达，而不是各留一份常量。

/** 单次 file_read 最多读入的字节数（防爆上下文） */
export const MAX_READ_BYTES = 200 * 1024

/** 单次工具结果最多返回的字符数（超出截断并标注） */
export const MAX_TOOL_OUT = 50 * 1024

/** 单文件写入上限（防模型写爆磁盘/内存） */
export const MAX_WRITE_BYTES = 10 * 1024 * 1024

/**
 * Monkey20 发现：写入上限（10MB）与读取上限（CLI 200KB / 桌面端 8MB）不成套。
 * 旧文案让调用方「拆分为多次 file_edit 追加」—— 但 file_edit 只能替换**已存在**的片段，
 * 追加要求原文本身就是 `old_string`，实际不可执行；`file_write` 也是整文件覆盖，不是追加。
 * 两处限制都在代码里，文案却指向做不到的动作。改成如实描述 + 给出真正可行的路径。
 */
export const WRITE_LIMIT_HINT =
  `请改用 run_command（如 head/tail 切分）把内容拆成多个文件各写一次，` +
  `再把需要的片段用 file_edit 拼进目标文件；单文件一次写不满时可先建空文件再分段 file_edit。`

/** 单条命令默认超时 */
export const DEFAULT_COMMAND_TIMEOUT_MS = 120_000

/** 单条命令超时硬上限（再长就不该同步等） */
export const MAX_COMMAND_TIMEOUT_MS = 600_000

/** 截断时保留头部的比例，其余留尾部（见 clampOutput 的说明） */
export const OUTPUT_HEAD_RATIO = 0.6

/**
 * 结果截断：超长时**头 60% + 尾 40%**，中间标注省略了多少字符。
 *
 * 为什么不只留头部（ISSUE #139-C）：失败的关键信息几乎总在**末尾** ——
 * 断言消息、堆栈、`exit code`、`npm ERR!`、`AssertionError`、超时提示。
 * 只留头部等于"看了一堆启动日志，恰好没看到为什么挂"。上限本身不动
 * （MAX_TOOL_OUT = 50KB，桌面与 CLI 同源），改的是这 50KB 花在哪。
 *
 * 取舍：尾部按"行"对齐（不切半行），头部不做对齐 —— 保证尾部第一条是完整行，
 * 免得堆栈首行被截成半句反而误导模型。
 */
export function clampOutput(s, max = MAX_TOOL_OUT) {
  const t = String(s || '')
  // M34-3：`max` 是外部传进来的（调用方算 `budget - tail` 时可能算出负数/NaN），
  // 旧写法直接拿去比较与 slice —— 负数下 `marker.slice(0, -5)` 反而**变长**，
  // NaN 下所有比较恒假，整个裁剪等于没发生（50KB 原文照样下发）。
  const cap = normalizeMax(max)
  if (t.length <= cap) return t
  // M33-2：`max` 是硬上限，截断标记也算在里面。
  // 旧写法头 60% + 尾 40% 之后再拼约 40 字符的标记，越界的那部分没人买单 ——
  // 结果恒比 max 长几十字符，`clampWithMeta` 再给它加一行元信息，就越发收不住。
  const headLen = Math.floor(cap * OUTPUT_HEAD_RATIO)
  const tailLen = cap - headLen
  const head = t.slice(0, headLen)
  // 尾部从换行之后开始，避免把一行切成两半
  let tailStart = t.length - tailLen
  const nl = t.indexOf('\n', tailStart)
  if (nl >= 0 && nl < t.length - 1) tailStart = nl + 1
  const omitted = tailStart - headLen
  const marker = `\n...[truncated ${omitted} chars]...\n`
  const out = head + marker + t.slice(tailStart)
  // 尾部对齐会让实际长度略有出入；超出就按「头 + 标记 + 尾」重新配平一次
  if (out.length <= cap) return out
  const room = cap - marker.length
  if (room <= 0) return marker.slice(0, cap)
  const keepHead = Math.floor(room * OUTPUT_HEAD_RATIO)
  const keepTail = room - keepHead
  return head.slice(0, keepHead) + marker + t.slice(t.length - keepTail)
}

/** 截断上限归一（M34-3）：非有限值回落默认，负数按 0 —— 调用方算错额度不该让裁剪失效 */
function normalizeMax(max) {
  const n = Number(max)
  if (!Number.isFinite(n)) return MAX_TOOL_OUT
  return Math.max(0, Math.floor(n))
}

/** 元信息（归因 / 上限 / 截断说明）默认上限：再长就是正文没收敛，不该全塞进提示 */
export const META_MAX_CHARS = 4096

/**
 * ISSUE #218：**元信息不受正文裁剪**。
 *
 * `grep` 的归因（「N 个文件超过 2MB 未读」）、`file_read` 的截断说明、`glob` 的上限提示
 * 都必须送达调用方 —— 它们混在正文里拼串时，正文一超 `MAX_TOOL_OUT` 就会被
 * `clampOutput` 的头 60% / 尾 40% 切掉中段，模型拿到的是「搜完了，没有」，而不是「有文件没读」。
 *
 * 做法：正文先按「总上限 - 元信息长度」裁剪，元信息原样缀在结尾。
 * 元信息自身超 `metaMax` 时截断并标注，保证结果总长仍受 `max` 约束。
 *
 * @param body   正文（可能很长）
 * @param meta   元信息（单条或多条，按顺序拼接，空值忽略）
 */
export function clampWithMeta(body, meta, max = MAX_TOOL_OUT, metaMax = META_MAX_CHARS) {
  const notes = (Array.isArray(meta) ? meta : [meta]).map((s) => String(s ?? '').trim()).filter(Boolean)
  if (!notes.length) return clampOutput(body, max)
  let tail = notes.join('；')
  if (tail.length > metaMax) tail = tail.slice(0, metaMax) + `…（元信息超长，已截断 ${tail.length - metaMax} 字符）`
  // M33-2：正文按 `max - tail` 裁，再加上换行与 tail 本身 —— 尾部那行换行没人计入，
  // 结果恒比 max 多 1~n 个字符，max 在这里是「软」的。下游多个结果拼接时会累积突破总额度。
  // 元信息实在太长（占满 max）时，只能把元信息也按 max 收口，不退回「元信息不受限」。
  // M34-3：与 clampOutput 同一口径，`max` 先归一 —— NaN 下 `tail.length >= max` 恒假，
  // 正文预算算成 `max - tail - 1` 也是 NaN，最后把不受限的原文整段下发。
  const cap = normalizeMax(max)
  if (tail.length >= cap) return tail.slice(0, cap)
  const bodyBudget = Math.max(0, cap - tail.length - 1)
  const head = clampOutput(String(body ?? ''), bodyBudget)
  return head ? `${head}\n${tail}` : tail
}

/**
 * 超时归一（保留给「已经过校验」的调用点）：非数/负数走默认，超过硬上限则钳制。
 *
 * ISSUE #213：`run_command` 不走这个函数了 —— 它对 `"abc"` / `-5` 静默回落默认值，
 * 是 `sanitizeCount` 缺陷面里最后一个没收口的参数。新调用方请用 `sanitizeTimeout`。
 */
export function normalizeTimeout(ms) {
  const n = Math.round(Number(ms) || DEFAULT_COMMAND_TIMEOUT_MS)
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_COMMAND_TIMEOUT_MS
  return Math.min(MAX_COMMAND_TIMEOUT_MS, Math.max(1000, n))
}

/**
 * 错误信息里的「拿到什么」：只报 kind + 规模，**绝不序列化整个值**（ISSUE #291 / MK-29 评审 P2-2）。
 *
 * 旧写法是 `${JSON.stringify(raw)?.slice(0, 60) ?? String(raw)}`，两个问题：
 *   1. `JSON.stringify` 对循环引用**抛 TypeError** —— 报错路径自己抛，上层拿到的是
 *      「Converting circular structure to JSON」，真正的成因（参数类型不对）被盖掉；
 *   2. 先 stringify 再 slice：5000 项数组要整份序列化完才截断，脏入参反而最贵。
 * 对排障来说 kind + 长度/键数足够定位，且恒不抛。
 */
export function describeValue(raw) {
  if (raw === null) return 'null'
  if (Array.isArray(raw)) return `数组(${raw.length})`
  if (typeof raw === 'object') {
    let keys = 0
    try {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      for (const _k in raw) {
        if (++keys > 3) break
      }
    } catch {
      return '对象'
    }
    return keys > 3 ? '对象(>3 键)' : `对象(${keys} 键)`
  }
  if (typeof raw === 'string') return raw.length > 40 ? `字符串(${raw.length} 字符)` : '字符串'
  return typeof raw
}

/** timeout 参数的下限（更短的时间片杀进程不可靠，产品口径见 ISSUE #190） */
export const MIN_COMMAND_TIMEOUT_MS = 1000

/**
 * `run_command.timeout` 的统一校验（ISSUE #213）。
 *
 * 与 `sanitizeCount` 同一口径：**非数字 / 非正数报错**（旧写法把它们吞成默认 120s，
 * 调用方按「我给了 5s」编排时序，实际等了两分钟，无人值守场景直接把拍次预算吃光）；
 * 触边界的处理沿用既有产品口径 —— 低于下限抬到 1000ms（#190，抬升必须可见）、
 * 超上限钳到 600s（回传 clamped 供调用方告知）。
 */
export function sanitizeTimeout(raw) {
  if (raw === undefined || raw === null || raw === '') return { value: DEFAULT_COMMAND_TIMEOUT_MS, clamped: false }
  const n = typeof raw === 'boolean' ? NaN : Number(raw)
  if (!Number.isFinite(n)) {
    return { error: `ERROR: timeout 非数字：${String(raw)}（应为 ${MIN_COMMAND_TIMEOUT_MS}~${MAX_COMMAND_TIMEOUT_MS} 的毫秒数）` }
  }
  const rounded = Math.round(n)
  // 下限不报错而是抬升：ISSUE #190 定过产品口径（更短时间片杀进程不可靠），
  // 且 cli.issue190 的契约是「抬升必须可见」而不是「拒绝」。抬升与否交给调用方比较
  // requested 与 value —— #190 的 raiseNote 已在做这件事，这里不重复回传。
  if (rounded <= 0) {
    return { error: `ERROR: timeout 必须为正的毫秒数（拿到 ${String(raw)}）` }
  }
  const value = Math.min(MAX_COMMAND_TIMEOUT_MS, Math.max(MIN_COMMAND_TIMEOUT_MS, rounded))
  return { value, clamped: rounded > MAX_COMMAND_TIMEOUT_MS }
}

export function sanitizeCount(raw, opts) {
  const name = opts.name
  const fallback = opts.fallback
  const max = opts.max
  const min = opts.min ?? 1
  if (raw === undefined || raw === null || raw === '') return { value: fallback, clamped: false }
  // 注：`opts` 的类型是对象字面量，内含 `:` —— gen-toolcore 的参数注解切割会误判，
  // 签名必须写成简单类型别名（见上方 CountOptions），否则生成物会崩。
  // ISSUE #284：`maxResults: [3]` 曾被 `Number([3])` 静默当成 3 —— 数组/对象不是「数字的另一种写法」，
  // 与 #282（字符串族）同族：替调用方猜的每一步都会在回执里消失。
  // ISSUE #291：报错文案走 describeValue —— 原写法对循环引用会抛，且在抛之前先整份序列化
  if (typeof raw === 'object') return { error: `ERROR: ${name} 必须是数字（拿到 ${describeValue(raw)}）` }
  const n = Number(raw)
  const range = max === Number.MAX_SAFE_INTEGER ? '应为正整数' : `应为 ${min}~${max} 的整数`
  if (typeof raw === 'boolean' || !Number.isFinite(n)) {
    return { error: `ERROR: ${name} 非数字：${String(raw)}（${range}）` }
  }
  if (n < min) return { error: `ERROR: ${name} 必须 ≥${min}（拿到 ${String(raw)}）` }
  const floored = Math.floor(n)
  return { value: Math.min(max, floored), clamped: floored > max }
}

export function sanitizeBool(raw, name, fallback = false) {
  if (raw === undefined || raw === null) return { value: fallback }
  if (typeof raw === 'boolean') return { value: raw }
  if (typeof raw === 'string') {
    const s = raw.trim().toLowerCase()
    if (s === 'true') return { value: true }
    if (s === 'false') return { value: false }
  }
  return { error: `ERROR: ${name} 必须是布尔值 true/false（拿到 ${describeValue(raw)}）` }
}

/**
 * 计数型参数的「整数字面量」校验（ISSUE #223）。
 *
 * `sanitizeCount` 直接 `Math.floor(n)`：`context: 1.9` 静默变成 1，调用方拿到 1 行上下文
 * 却以为自己要了 2 行。同类还吃过 `max_results: 10.9 → 10`。
 * 口径：带小数就报错（提示用 floor/ceil 取整），不做四舍五入也不做静默向下取整。
 */
export function sanitizeInt(raw, opts) {
  if (raw !== undefined && raw !== null && raw !== '' && typeof raw !== 'boolean') {
    const n = Number(raw)
    if (Number.isFinite(n) && !Number.isInteger(n)) {
      return {
        error: `ERROR: ${opts.name} 必须是整数（拿到 ${String(raw)}）；小数不会四舍五入，请显式取整`,
        clamped: false
      }
    }
  }
  return sanitizeCount(raw, opts)
}

export function sanitizeString(raw, opts) {
  if (raw === undefined || raw === null) return { value: opts.fallback ?? '' }
  if (typeof raw !== 'string') {
    return { error: `ERROR: ${opts.name} 必须是字符串（拿到 ${describeValue(raw)}）` }
  }
  if (raw.includes('\u0000')) return { error: `ERROR: ${opts.name} 含 NUL 字符（非法路径/参数）` }
  return { value: opts.trim ? raw.trim() : raw }
}
