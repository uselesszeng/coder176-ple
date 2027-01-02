/**
 * tools.mjs —— coder176 内置工具（file_read / file_write / file_edit / grep / run_command）
 *
 * 安全设计：
 *  - 所有路径参数先 resolve 到绝对路径，再强制落在 cwd（工作目录）内 —— 拒绝 .. 逃逸；
 *  - file_write 用「临时文件 + rename」原子写（验收：写入产物前原子化）；
 *  - run_command 经 shell 执行（支持管道/&&），带单命令超时，子进程登记到 proc.ts 便于整树清理；
 *  - 权限门：read/grep 始终放行；write/edit/command 在无 --yolo 的无头模式下直接拒绝
 *    （无头模式绝不等待键盘输入），返回结构化错误让模型自行收尾。
 *  - 危险门（v0.57.16，#98）：run_command 先过危险分级，再走权限门。
 *    判定取自 src/shared/toolcore/danger.ts（与桌面端同一份），成因文案取 cli/lib/danger.mjs。
 *    --yolo 只免「授权」这一层，不免「不可逆操作」这一层。
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import { Worker } from 'node:worker_threads'
import { runShell } from './proc.mjs'
// PLE 参赛版裁剪：deploy_submit（root 管家）与 cnb 工具不属于赛事场景，已移除
// （对应 import / TOOL_SCHEMAS 注册 / executeTool case 三处一并删除）。
// PLE relay 模式：TASK_RELAY_URL 存在时，文件/命令工具改走 taskbridge.Relay（见文件尾部）。
import { relayEnabled, relayCall, taskPath, shQuote, TASK_WORKDIR } from './relay.mjs'
// ISSUE #100：路径判定 / 替换语义 / 危险命令 / 限额 与桌面端共用同一份实现。
// 这里的 .mjs 由 src/shared/toolcore/*.ts 剥类型生成（npm run gen:toolcore），逻辑逐字一致。
// ISSUE #98 的 `危险原因`（reason）仍在 cli/lib/danger.mjs —— 判定取值走 toolcore，
// 成因文案留在 CLI 侧，两边不重复维护正则。
import { dangerReason } from './danger.mjs'
import {
  safeResolve as coreSafeResolve,
  applyEdit,
  isDangerous,
  MAX_READ_BYTES,
  MAX_TOOL_OUT,
  MAX_WRITE_BYTES,
  WRITE_LIMIT_HINT,
  sanitizeTimeout,
  normalizeTimeout,
  clampOutput as coreClampOutput,
  clampWithMeta as coreClampWithMeta,
  sanitizeBool,
  sanitizeCount,
  sanitizeInt,
  // ISSUE #292：glob 编译与桌面端共用同一份（此前各一份，#185/#188/#206/#208 未同步）
  globToRegExp,
  normalizeGlob,
  splitGlobNegation,
  splitTopLevel,
  normalizeGlobBranch,
  compileGlobMatcher
} from '../../src/shared/toolcore/index.gen.mjs'

// 既有导入方（cli 测试与 scripts）按这些名字取，保持导出面不变
export { globToRegExp, normalizeGlob, splitGlobNegation, splitTopLevel, normalizeGlobBranch, compileGlobMatcher }

// 限额统一在 src/shared/toolcore/limits.ts —— 两端不再各写一份数字（ISSUE #100）
const GREP_TIME_BUDGET_MS = 5000 // grep 总时间预算（v0.57.0 monkey 修复：防灾难性回溯正则挂死进程）
const GREP_MAX_LINE = 8192 // 超长行按窗口匹配（单行内回溯才可能失控，切窗即止损）
// ISSUE #153：老实现是 `l.slice(0, GREP_MAX_LINE)` 后整行丢弃尾部 —— 截断点之后的命中被静默吞掉。
// 现在改成「切窗」，命中位置按窗口偏移还原；上下文仍取自整行。
const GREP_MAX_FILE_BYTES = 2 * 1024 * 1024 // 单文件读取上限：再大就是日志/产物，读进来会撑爆内存
const GREP_CONTEXT_MAX = 10 // context 行数硬上限
// ISSUE #165：目录遍历深度硬上限。旧值 24 是「防软链环」的护栏，但它**静默**生效 ——
// 深于此的目录整片不进入结果，返回「没有匹配」，调用方据此判定「文件不存在」。
// 30 层实测：glob **/target.txt → 没有匹配；同文件放在顶层却能找到。
const WALK_MAX_DEPTH = 32
// v0.57.15（monkey R7）：同步 re.test() 不可被时间预算抢占 —— 预算检查只发生在「行循环」之间，
// 一旦某一行进入灾难性回溯就再也回不到检查点。因此把匹配搬进 worker 线程，用硬超时兜底：
// worker 内部对「单行匹配」做预算检查，超即上报，主线程仍保留 terminate 兜底。
const GREP_MATCH_TIMEOUT_MS = 750 // 单次「正则 × 行集」匹配的硬上限（同时也是金丝雀的兜底压缩值）
// v0.58.3（monkey R3）金丝雀重新标定 —— 旧标定有两处**实测不成立**：
//   ① 旧注释称「正常正则恒定 ~25ms，那 25ms 是 worker 启动开销」：v24 实测 worker 冷启动
//      ≈43ms（区间 41~52ms），200ms 的金丝雀预算里有 4/5 花在启动上，被测正则只有 ~150ms 可崩；
//   ② 旧注释称「(a|aa)+$ 在 len=32 时 980ms」：同环境实测 119~233ms。
// 结果：(a|aa)+b / (a|aa)*c / (a|a)+$ 在 len=32 上就要 >3s，却全部从 200ms 的网眼里漏过，
// 只靠调用方 5s 总预算兜底 —— 而那是「结果不全」，不是「已拒绝」。
//
// 重新标定分两步，都基于**同一 worker 内、逐档实测**，不依赖机器速度：
//   A 绝对闸：任一档单次匹配 ≥ GREP_CANARY_ABS_MS 即判灾难级（`(a+)+b` 在 len=10 就 14.6ms）；
//   B 成长闸：两个短档的相邻增幅 ≥ GREP_CANARY_GROWTH 即判灾难级。
//     实测「每 +4 字符的增长倍数」——正常正则 ≤2.3×（22 条常见形态，含 `[a-z]+\d` / 邮箱 / 中文），
//     灾难形态 ≥4×（`(a|aa)+$` / `(a|a)*$` / `(a|aa)+b` / `(a|aa)*c` / `(a+)+b` 全族均 ≥3.4× 且多数 >10×）。
// 阶梯前两档取得**足够短**（10/12 字符），保证「从没被金丝雀拒绝过」的正则在这里总走得动：
// (a|aa)+b 在 12 字符只要 2.1ms。一旦判定为灾难级立刻返回，不再往上加长度。
// 阶梯步长 4 而不是 2：步长 2 时灾难态单档只涨 ~2.6×，且 10 字符档常在亚微秒级（0.005ms 上下），
// 信噪比太差 —— 实测 `(a|aa)+$` 在步长 2 下时拒时放（4 次里 2 次漏）。步长 4 把成长闸从
// 「还没起量的 2.6×」挪到「已经起量的 20~30×」，判定从「看运气」变成「确定性」。
// 阶梯取到 24 字符：`(a|aa)+$` 这一族要等到 20 字符之后才起量
// （实测 8/12/16/20/24 字符 = 0.002 / 0.013 / 0.088 / 0.6 / 4.1ms）。
// 24 字符这一档把 20 档「刚好压线」的不确定性变成 8× 余量。
// 同规模下正常正则始终 ≤0.01ms（实测 22 条常见形态），这一档的代价同样可以忽略。
const GREP_CANARY_LADDER = [8, 12, 16, 20, 24] // 逐档加长（步长 4），任一档触阈即返回
const GREP_CANARY_TIMEOUT_MS = 2000 // 金丝雀阶段硬超时（含 worker 启动 ~43ms，留足安全垫）
const GREP_CANARY_ALPHABET = ['a', 'x', '0', 'b', '1', 'y'] // 见 canaryInputs 注释
const GREP_CANARY_ABS_MS = 0.5 // 绝对闸：单档实测 ≥0.5ms 即判灾难级（正常正则 20 字符实测 ≤0.01ms，50× 余量）
const ALPHABET = GREP_CANARY_ALPHABET
// 成长闸：相邻档增幅 ≥2×。实测正常正则 ≤1.24×（8→12→16 三档，22 条常见形态）；
// 灾难态 12→16 实测 2.2~9.4×。取 2× 是「明显大于 1」而不是「离正常值很近」。
const GREP_CANARY_GROWTH = 2
const GREP_CANARY_MIN_MS = 0.02 // 增幅比的分母下限：低于此值说明「还没起量」，成长比不可信
// ISSUE #88：亚毫秒计时噪声下限。实测正常字面量相邻档可算出 5.2×（0.0006→0.0031ms），
// 纯属定时器/调度噪声；而真灾难态在 12 字符档已 ≥0.05ms，抬高这个下限不损失检出力。
const GREP_CANARY_NOISE_FLOOR_MS = 0.002
/**
 * ISSUE #1046（R129）：成长闸的绝对量级前置（ms）。
 * 本档代表值低于它时直接跳过成长判定 —— 该量级下进程调度粒度已盖过 re.test 本身，
 * 比值测的是「被切了几次」而不是「回溯量涨了多少」。
 * 取 0.05：真灾难态在 12 字符档就已 ≥0.05ms，正常正则 24 字符档实测 ≤0.005ms，两侧各留一个数量级。
 */
const GREP_CANARY_GROWTH_FLOOR_MS = 0.05
// ISSUE #177 续：阶梯稳定增长判据（见 worker 内 steadyGrowth）。
// minFactor=2 与成长闸阈值同口径；允许一段不达标（真灾难态在最短档常常还没起量）。
const GREP_CANARY_MONOTONE = { minFactor: 2 }
// ISSUE #177 续：内核时间片（Linux 默认 1ms @ 250Hz）。低于它的计时读数只是量化噪声，
// 再「整齐」的阶梯也不足以定罪 —— 这是把「满载下偶发误伤」压到零的最后一道闸。
const GREP_CANARY_TICK_MS = 1

/**
 * ISSUE #293：本地 `sanitizeCount` / 其历史契约兜底注释一并删除，改用 toolcore 那一份（与桌面端同源）。
 * 旧本地版与 toolcore 有四处分叉：
 *   ① 数组/对象被 `Number()` 静默转数（`max_results: [3]` → 3），与 #284 的修复背道而驰；
 *   ② `true` 被当 1、`1.9` 的报错文案与 toolcore 不同（两端对同一入参给两种结论）；
 *   ③ 循环引用的报错路径自己抛 TypeError，真正的成因被盖掉（#291 只在 toolcore 侧修了）；
 *   ④ 脏值整份序列化进错误文案（5000 项数组全量拼进回执）。

/**
 * ISSUE #199：单段、无通配、与 cwd 下某个目录同名的模式，按「目录名」而非「扩展名简写」理解。
 * 只看单段（不含 `/`、`*`、`?`、`[`、`{`），命中即返回 true；否则交给 normalizeGlob。
 */
function isDirNamePattern(cwd, pattern) {
  const p = String(pattern || '').trim()
  // 字符类里的 `/` 不需要转义（no-useless-escape）
  if (!p || /[/?*[\]{}]/.test(p) || p.includes(',')) return false
  try {
    return fs.statSync(path.join(cwd, p)).isDirectory()
  } catch {
    return false
  }
}

function globHit(re, relPath, name) {
  return re.test(relPath) || re.test(name)
}

/**
 * 读进来的文本先归一成 LF。
 *
 * CRLF / CR：不归一的话每一行都带着 \r 尾巴 —— `hello$`、`\bfoo\b` 这类最常见的写法在 Windows
 * 文件上整片漏配（ISSUE #243）。
 * ISSUE #238：Unicode 行分隔符（NEL / LS / PS）同样是换行 —— 编辑器、Vim、sed 都按它们断行，
 * 只有 `wc -l` 不认。不归一的话工具报的行号与用户眼里的行号对不上，且是静默错位。
 */
const UNICODE_LINE_SEP = /\r\n?|[\u0085\u2028\u2029]/g

function normalizeLines(text) {
  const t = /[\r\u0085\u2028\u2029]/.test(text) ? text.replace(UNICODE_LINE_SEP, '\n') : text
  return t.split('\n')
}

/**
 * ISSUE #327：「按 UTF-8 解码再编码」是否丢字节 —— 非法序列变 U+FFFD，再编码成 EF BF BD。
 * 直接做一次往返判断，不猜字节。
 */
function isLossyUtf8(buf) {
  return !Buffer.from(buf.toString('utf8'), 'utf8').equals(buf)
}

/**
 * ISSUE #329：grep 的「行」去掉了末尾换行产生的空串 —— 末尾换行是**结束符不是空行**。
 * 留一个空串下来，`^$` 会在没有空行的文件上假命中，`-A` 上下文会多印一行 `file-4- `。
 * 只给 grep 用：`file_read` 的 offset/行号语义依赖 `normalizeLines` 保留末尾元素（#163）。
 */
function normalizeLinesForGrep(text) {
  const lines = normalizeLines(text)
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop()
  return lines
}

/**
 * ISSUE #238：在**归一后**的文本上定位命中，但把替换写回**原始磁盘文本**的对应区段。
 *
 * 为什么不能直接写回归一后的全文：归一是有损的（NEL/LS/PS 与 CRLF 都变成 LF），
 * 整体写回会把「本次没碰的行」的换行符也改掉。这里用偏移映射把改动限制在命中区段。
 *
 * 归一映射是逐字符 1→1 或 2→1（\r\n）的，所以只需沿原文走一遍建偏移表。
 */
function replaceInDiskText(diskText, normText, oldStr, newStr, replaceAll, crlfFile) {
  // 归一后位置 → 原文位置（长度 = normText.length + 1）
  const map = new Array(normText.length + 1)
  let oi = 0
  let ni = 0
  while (oi < diskText.length) {
    map[ni] = oi
    // \r\n 归一成一个 \n，其余（\r / NEL / LS / PS）都是 1→1
    oi += diskText[oi] === '\r' && diskText[oi + 1] === '\n' ? 2 : 1
    ni += 1
  }
  map[ni] = oi

  // 命中区段（归一坐标）
  const spans = []
  if (replaceAll) {
    let from = 0
    for (;;) {
      const at = normText.indexOf(oldStr, from)
      if (at === -1) break
      spans.push([at, at + oldStr.length])
      from = at + oldStr.length
    }
  } else {
    const at = normText.indexOf(oldStr)
    spans.push([at, at + oldStr.length])
  }

  // 写回原文，命中区段换成 newStr（按**命中区段所在行**的换行风格还原）
  let out = ''
  let cursor = 0
  for (const [a, b] of spans) {
    out += diskText.slice(map[cursor] ?? 0, map[a])
    out += restoreEol(newStr, eolAt(diskText, map[a] ?? 0), crlfFile)
    cursor = b
  }
  out += diskText.slice(map[cursor] ?? diskText.length)
  return out
}

/**
 * 命中区段所在行的行尾形态。
 *
 * **先向后**找本行的行尾（区段所在行自己的换行才算数），本行没有行尾（文件末行无换行）
 * 才回退向前找上一行。向后找时遇 `\r` 要连看一位，否则 `\r\n` 会被认成 `\r`。
 */
function eolAt(diskText, offset) {
  for (let i = offset; i < diskText.length; i++) {
    const ch = diskText[i]
    if (ch === '\r') return diskText[i + 1] === '\n' ? '\r\n' : '\r'
    if (ch === '\n') return '\n'
    if (ch === '\u0085' || ch === '\u2028' || ch === '\u2029') return ch
  }
  for (let i = offset - 1; i >= 0; i--) {
    const ch = diskText[i]
    if (ch === '\n') return diskText[i - 1] === '\r' ? '\r\n' : '\n'
    if (ch === '\r') return '\r'
    if (ch === '\u0085' || ch === '\u2028' || ch === '\u2029') return ch
  }
  return ''
}

/**
 * ISSUE #242：newStr 的换行先归一成 LF，再按目标行尾还原。
 * 旧实现是全文二分（只有 crlfFile 才还原），裸 CR 与混合行尾文件走不到还原分支，
 * 于是「改一行」把该行写成了与文件其余部分不同的 LF。
 */
function restoreEol(newStr, eol, crlfFile) {
  const lf = String(newStr).replace(/\r\n|[\r\u0085\u2028\u2029]/g, '\n')
  const target = eol || (crlfFile ? '\r\n' : '\n')
  return lf.replace(/\n/g, target)
}

/**
 * ISSUE #241：工具结果里的**路径**一律做控制字符转义。
 *
 * 文件名允许含 \n / \r / ESC / NUL。原样拼进结果会破坏「路径:行号: 内容」的行结构
 * （下游按行长回落模型），ESC 还能在终端/日志里改写显示。展示层转义成可见字形，
 * 磁盘上的名字不变，仍可用 file_read 精确打开。
 */
function escapeCtlPath(p) {
  // ISSUE #237：只转 ASCII 控制区不够 —— C1 区（\u0080-\u009f）含 8 位 CSI，Unicode Zl/Zp 是
  // 货真价实的换行，双向控制符能改写显示顺序。它们同属不可信字节进上下文，一并转义。
  // eslint-disable-next-line no-control-regex
  const ctl = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u200e\u200f\u202a-\u202e\u2066-\u2069]/g
  return String(p).replace(ctl, (ch) => {
    if (ch === '\n') return '\\n'
    if (ch === '\r') return '\\r'
    if (ch === '\t') return '\\t'
    return `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`
  })
}

/** 结果截断：统一走 toolcore（与桌面端同一套上限与截断标记） */
function clampOutput(s) {
  return coreClampOutput(s, MAX_TOOL_OUT)
}

/**
 * ISSUE #218：正文 + 元信息（归因 / 上限 / 截断说明）。
 * 元信息**不受正文裁剪** —— 旧实现拼成一个串再 clamp，正文一超 50KB，
 * 排尾的「N 个文件超过 2MB 未读」就被切掉，模型把「没搜全」读成「没有」。
 */
function clampWithMeta(body, meta) {
  return coreClampWithMeta(body, meta, MAX_TOOL_OUT)
}

/**
 * ISSUE #222：正则编译的唯一入口（CLI）。
 *
 * 旧实现只给 `i` 标志，于是 `\p{L}+` / `\u{4f60}` 这类**只在 u 模式下成立**的写法
 * 语法合法却不命中 —— 标准的静默假阴性，归因里还写着「没有匹配」。
 * 现在优先带 `u`；`u` 下语法非法（`a{` / `x{,3}` / `[a-` 这类历史宽松写法）时回退无 `u`，
 * 并把「回退过」告知调用方，不让语法降级悄悄发生。
 *
 * @returns {{re: RegExp|null, flags: string, note: string, error: string}}
 */
export function compileSearchRegex(pattern, ignoreCase) {
  const base = ignoreCase ? 'i' : ''
  try {
    return { re: new RegExp(pattern, base + 'u'), flags: base + 'u', note: '', error: '' }
  } catch (e) {
    try {
      const re = new RegExp(pattern, base)
      return {
        re,
        flags: base,
        note: `该模式在 Unicode 模式下非法（${e?.message || e}），已按非 Unicode 模式执行；\\p{…} / \\u{…} 这类语法在此模式下不生效`,
        error: ''
      }
    } catch (e2) {
      return { re: null, flags: base, note: '', error: `ERROR: 正则非法：${e2?.message || e2}` }
    }
  }
}

/**
 * ISSUE #166：命中行展示以**命中点**为锚，不再从行首固定切 200 字符。
 * 旧实现 `lines[i].trim().slice(0, 200)` 对长行只给出行首 —— 命中点若在 200 字符之后，
 * 结果里既看不到命中位置，也看不出为什么这行算命中（模型会怀疑是假阳性）。
 * 同时 `trim()` 抹掉前导空白，破坏缩进与 `^ {N}` 这类锚点语义（正则判定用原文，展示用裁剪文，二者不一致）。
 */
function snippetAround(line, pattern, flags) {
  const SNIPPET = 200
  const s = String(line)
  let from = 0
  if (s.length > SNIPPET) {
    try {
      const re = new RegExp(pattern, flags)
      const m = re.exec(s)
      if (m && m.index + m[0].length > SNIPPET) from = Math.max(0, m.index - Math.floor(SNIPPET / 2))
    } catch { /* 正则已在上游校验过，这里只做展示降级 */ }
  }
  let out = s.slice(from, from + SNIPPET)
  if (from > 0) out = '…' + out
  if (from + SNIPPET < s.length) out += '…'
  return out
}

/** CLI 侧 IO 注入：判定在 toolcore，IO 用 node 的 fs / path */
export const cliPathIo = {
  resolve: (...p) => path.resolve(...p),
  dirname: (p) => path.dirname(p),
  basename: (p) => path.basename(p),
  join: (...p) => path.join(...p),
  realpath: (p) => fs.promises.realpath(p),
  sep: path.sep,
  // 与桌面端 same 判据（#609）：macOS 的 APFS 默认大小写不敏感。
  // 真相源是 src/shared/permission.ts 的 pathCaseInsensitive（CLI 是 .mjs，不引 TS）。
  caseInsensitive: process.platform === 'win32' || process.platform === 'darwin'
}

/**
 * 解析并校验路径：必须落在 cwd 内（realpath 级，软链接会被展开后重新判定）。
 * 非法返回 null。ISSUE #97 / #100：与桌面端 safeResolve 同一份实现 ——
 * 旧版只做字符串前缀（safeJoin），工作区里放个指向外部的软链接就能越界。
 */
export async function safeJoin(cwd, p) {
  return coreSafeResolve(cwd, p, cliPathIo)
}

/**
 * 兼容旧导出（v0.57.0 的「事后补救」层）：判定已并入 safeResolve。
 * 保留它只为既有调用点与测试不跟着改 —— 越界已在 safeJoin 内一次判完，
 * 所以这里恒返回 blocked=false。注意调用点仍须早于任何 fs 探测
 * （existsSync / statSync / readdir）：探测本身就会跟随链接摸到 cwd 外。
 * @returns {{ abs: string, blocked: boolean }}
 */
export function realpathGuard(cwd, abs) {
  return { abs, blocked: false }
}

export const TOOL_SCHEMAS = [
  {
    type: 'function',
    function: {
      name: 'file_read',
      description: 'Read a text file inside the working directory. Returns the file content (max 200KB).',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'File path, relative to the working directory' },
          offset: { type: 'number', description: 'Start line (1-based, optional)' },
          limit: { type: 'number', description: 'Max lines to read (optional)' }
        },
        required: ['path']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'file_write',
      description: 'Create or fully overwrite a text file (atomic: temp file + rename). Parent dirs are created automatically.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'File path, relative to the working directory' },
          content: { type: 'string', description: 'Full file content' }
        },
        required: ['path', 'content']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'file_edit',
      description: 'Replace an exact old_string with new_string in a file. Fails if old_string appears 0 or >1 times (unless replace_all).',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'File path, relative to the working directory' },
          old_string: { type: 'string' },
          new_string: { type: 'string' },
          replace_all: { type: 'boolean' }
        },
        required: ['path', 'old_string', 'new_string']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'grep',
      description:
        'Search file contents recursively for a regex pattern (skips node_modules/.git/dist/out/coverage and dot-directories). ' +
        'Returns "path:line: text" hits with a total count.',
      parameters: {
        type: 'object',
        properties: {
          pattern: { type: 'string', description: 'JavaScript regex (or plain text when literal=true)' },
          path: { type: 'string', description: 'File or directory to search, relative to the working directory' },
          glob: {
            type: 'string',
            description:
              'File filter, comma-separated. Supports *, **, ?, {a,b}. Without "/" it matches file names anywhere ("*.ts"); ' +
              'with "/" it matches the path from the search root ("src/**/*.ts").'
          },
          ignoreCase: { type: 'boolean', description: 'Case-insensitive. Defaults to TRUE; set false for strict matching.' },
          literal: { type: 'boolean', description: 'Treat pattern as plain text (regex metacharacters escaped)' },
          context: { type: 'number', description: 'Lines of context before/after each hit (0-10, default 0)' },
          filesOnly: { type: 'boolean', description: 'Only list matching file paths' },
          includeHidden: { type: 'boolean', description: 'Also search dot-directories (default false)' },
          exclude: { type: 'string', description: 'Extra comma-separated globs to skip' },
          max_results: { type: 'number', description: 'Max matches (default 100, max 200); filesOnly=true 时按文件数计，上限 500' }
        },
        required: ['pattern']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'glob',
      description:
        'Find files by name/path pattern (no content search). Faster and cheaper than grep when you only need to locate files. ' +
        'Supports *, **, ?, {a,b}; comma-separated for multiple patterns.',
      parameters: {
        type: 'object',
        properties: {
          pattern: { type: 'string', description: 'Glob pattern, e.g. "**/*.test.mjs" or "src/**/*.{ts,tsx}"' },
          path: { type: 'string', description: 'Directory to search, relative to the working directory (default ".")' },
          max_results: { type: 'number', description: 'Max files to return (default 100, max 500)' },
          includeHidden: { type: 'boolean', description: 'Also include dot-directories/files (default false)' }
        },
        required: ['pattern']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'run_command',
      description: 'Run a shell command in the working directory (supports pipes, &&, redirects). Returns stdout/stderr with exit code.',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'The command to run' },
          // ISSUE #156：正式名 timeout_ms；老写法 timeout 作为别名接受并生效（不再静默忽略）
          timeout_ms: { type: 'number', description: 'Per-command timeout in ms (default 120000, max 600000). Alias: timeout' },
          timeout: { type: 'number', description: 'Alias of timeout_ms' }
        },
        required: ['command']
      }
    }
  }
]

export const TOOL_NAMES = new Set(TOOL_SCHEMAS.map((t) => t.function.name))

/**
 * ISSUE #1685（R-c）：走「权限门」（ensureWritePermission）的工具集合 ——
 * 写文件 / 改文件 / 执行命令。runAgent 据此在无头无授权回调时做「快速拒绝」预判。
 * 只读工具（file_read / grep / glob）不在集合内，始终放行。
 * 注意 run_command 另有「危险门」（#98，先于权限门）：无头无 ask 时危险命令同样被拒，
 * 所以对任务整体而言 run_command 都属于「没有授权就走不下去」的一类。
 * ⚠️ 新增需要授权的工具时，这里与 executeTool 的权限门必须同步登记。
 * PLE 参赛版：deploy_submit 已裁剪；relay 远程模式下危险门自动放行（任务容器是隔离沙箱）。
 */
export const PERMISSION_TOOLS = new Set(['file_write', 'file_edit', 'run_command'])

/**
 * 执行一个工具调用。
 * @param {string} name
 * @param {object} args
 * @param {{ cwd: string, yolo: boolean, ask?: (q: string) => Promise<boolean>, onFileWritten?: (p: string) => void }} ctx
 * @returns {Promise<string>} 工具结果文本（ERROR: 前缀表示失败）
 */
export async function executeTool(name, args, ctx) {
  // PLE relay 模式：所有文件/命令工具作用于任务容器（TASK_WORKDIR），不走本地 fs。
  // 本地模式（未设 TASK_RELAY_URL）行为逐字不变。
  if (relayEnabled()) return executeToolRemote(name, args, ctx)
  const cwd = ctx.cwd
  try {
    switch (name) {
      case 'file_read': {
        // ISSUE #97 / #100：realpath 级判定，软链接指向工作区外时直接拒绝（旧版只看字符串前缀）
        const abs = await safeJoin(cwd, args?.path)
        if (!abs) return 'ERROR: 路径越界或为空 —— 文件必须位于工作目录内。'
        // D9：图像 → 视觉队列（本地模式与 relay 同口径）；非图像回落下方原文本逻辑，零变化
        const img = await tryVisionImage(abs, args?.path, ctx, async () => fs.readFileSync(abs))
        if (img !== null) return img
        // ISSUE #97：读侧此前只有 safeJoin —— cwd 内放一个指向外部的 symlink 就能把
        // cwd 外的文件整篇读出来（写类工具早有这道闸，读侧漏了，而读侧泄密更直接）。
        // 注意必须在 existsSync/statSync **之前**拦：先 stat 就已经跟随链接摸到外部文件了。
        if (realpathGuard(cwd, abs).blocked) {
          return `ERROR: 路径「${args?.path}」经符号链接解析后越出工作目录，已拒绝读取。`
        }
        if (!fs.existsSync(abs)) return `ERROR: 文件不存在：${args?.path}`
        const st = fs.statSync(abs)
        if (!st.isFile()) return `ERROR: 不是普通文件：${args?.path}`
        let buf = fs.readFileSync(abs)
        // ISSUE #163：截断事实必须随结果返回 —— 否则模型拿到半截文件当完整内容做编辑/结论。
        let byteTruncated = false
        if (buf.length > MAX_READ_BYTES) { buf = buf.subarray(0, MAX_READ_BYTES); byteTruncated = true }
        // ISSUE #243：行尾归一。旧实现按 `\n` 切，CRLF 文件每行尾部带 `\r`：
        // 模型照着回读内容拼 old_string 去 file_edit，字面量匹配必然落空。
        const text = buf.toString('utf8')
        const lines = normalizeLines(text)
        // ISSUE #163：offset 解析统一成一个判据（旧实现 `Number(x)||1` 把 0 / 非数 / NaN 都吞成 1，
        // `Math.max(1, …)` 又把负数也吞成 1；负数不该『静默变成从头读』）
        const rawOffset = args?.offset
        const offsetNum = Number(rawOffset)
        let badOffset = ''
        if (rawOffset !== undefined && rawOffset !== null && rawOffset !== '') {
          if (!Number.isFinite(offsetNum)) badOffset = `offset 非数字：${String(rawOffset)}`
          else if (offsetNum < 1) badOffset = `offset 必须 ≥1（拿到 ${offsetNum}）`
        }
        if (badOffset) return `ERROR: ${badOffset}。行号从 1 开始。`
        const offset = rawOffset === undefined || rawOffset === null || rawOffset === '' ? 1 : Math.round(offsetNum)
        // ISSUE #186：limit 与 offset 同口径 —— 非法值报错而不是静默返回整个文件
        const limitRes = sanitizeInt(args?.limit, { name: 'limit', fallback: 0, max: Number.MAX_SAFE_INTEGER })
        if (limitRes.error) return limitRes.error
        const limit = limitRes.value
        // ISSUE #163：offset 越过文件末尾时旧实现返回空串 —— 与「文件是空的」无法区分
        if (offset > lines.length) {
          return `ERROR: offset=${offset} 越过文件末尾（${args?.path} 共 ${lines.length} 行）。行号从 1 开始。`
        }
        const slice = limit > 0 ? lines.slice(offset - 1, offset - 1 + limit) : lines.slice(offset - 1)
        const body = slice.join('\n')
        // ISSUE #163：提示必须**前置** —— 尾部提示会被 clampOutput 的 50KB 截断吃掉，
        // 偏偏超限场景正是结果最长、最会被截的那种（实测 200KB 文件提示落在第 51215 字符之后）。
        const notes = []
        if (byteTruncated) notes.push(`文件超过单次读取上限 ${Math.round(MAX_READ_BYTES / 1024)}KB，已截断（可用 offset 续读）`)
        return clampOutput(notes.length ? `（${notes.join('；')}）\n${body}` : body)
      }
      case 'file_write': {
        if (!(await ensureWritePermission(ctx, `写入文件 ${args?.path}`))) return 'ERROR: 用户未授权写文件（无头模式请加 --yolo 自动授权全部工具）。'
        const abs = await safeJoin(cwd, args?.path)
        if (!abs) return 'ERROR: 路径越界或为空（含符号链接指向工作目录外）—— 文件必须位于工作目录内。'
        // ISSUE #214：写侧从未判「目标是目录」—— 读侧早就有 `不是普通文件`，写侧一路走到
        // atomicWrite 才炸在 rename 上，回执里带出临时文件名与宿主绝对路径（EISDIR 原样透出）。
        const dirGuard = targetKind(abs, cwd, args?.path)
        if (dirGuard) return dirGuard
        // ISSUE #237：content 缺失 / null / 非字符串此前一律 String() 强转后落盘 ——
        // null 变空串（整文件清零）、{a:1} 变 "[object Object]"。写类工具「成功清空」比报错危险得多。
        const content = args?.content
        if (typeof content !== 'string') {
          return `ERROR: content 必须是字符串（拿到 ${content === null ? 'null' : Array.isArray(content) ? '数组' : typeof content}）。写空文件请显式传 content: ""。`
        }
        if (Buffer.byteLength(content, 'utf8') > MAX_WRITE_BYTES) {
          // Monkey20：旧文案「拆分为多次 file_edit 追加」不可执行（file_edit 只能替换已有片段）
          return `ERROR: 内容超过单文件写入上限（${Math.round(MAX_WRITE_BYTES / 1024 / 1024)}MB）。${WRITE_LIMIT_HINT}`
        }
        fs.mkdirSync(path.dirname(abs), { recursive: true })
        atomicWrite(abs, content)
        ctx.onFileWritten?.(abs)
        return `已写入 ${path.resolve(cwd) === abs ? abs : path.relative(cwd, abs) || abs}（${Buffer.byteLength(content, 'utf8')} 字节）。`
      }
      case 'file_edit': {
        if (!(await ensureWritePermission(ctx, `修改文件 ${args?.path}`))) return 'ERROR: 用户未授权修改文件（无头模式请加 --yolo 自动授权全部工具）。'
        const abs = await safeJoin(cwd, args?.path)
        if (!abs) return 'ERROR: 路径越界或为空（含符号链接指向工作目录外）—— 文件必须位于工作目录内。'
        if (!fs.existsSync(abs)) return `ERROR: 文件不存在：${args?.path}`
        // ISSUE #214：同 file_write，先给结构化拒绝，别让 EISDIR 原文冒到模型侧
        const dirGuard = targetKind(abs, cwd, args?.path)
        if (dirGuard) return dirGuard
        const oldStr = String(args?.old_string ?? '')
        const newStr = String(args?.new_string ?? '')
        if (!oldStr) return 'ERROR: old_string 不能为空。'
        // ISSUE #327：编辑链路必须字节无损。旧实现按 utf8 读，非法字节变成 U+FFFD，
        // 写回时整体编码 —— 改一行就会把命中区段外的非法字节永久改成 EF BF BD。
        // 有损文件改用拉丁 1「影子」：每字节 1 字符、可逆，匹配与回填都在影子上做（下标即偏移）。
        const diskBuf = fs.readFileSync(abs)
        const lossy = isLossyUtf8(diskBuf)
        const diskText = lossy ? diskBuf.toString('latin1') : diskBuf.toString('utf8')
        // ISSUE #243：与 file_read 同一归一（CRLF / CR → LF）。不归一的话回读的片段
        // 与磁盘原文对不上，`old_string` 永远「未找到」；文件本来就是 LF 时原样返回，不污染换行符。
        const crlfFile = diskBuf.toString('latin1').includes('\r\n')
        // ISSUE #238：这里必须与 normalizeLines 同口径 —— 原先是内联的 `indexOf('\r')` 判断，
        // 归一集合只含 CR，Zl/Zp 不走归一就与原函数分叉（修一处漏一处）。
        const text = normalizeLines(diskText).join('\n')
        // ISSUE #96 / #100：字面量替换。旧版 `text.replace(oldStr, newStr)` 会解释
        // `$&` / `$1` / `` $` `` / `$'` —— 写进去的和模型给的不是同一份，却回「已修改」。
        // ISSUE #224：`!!args.replace_all` 把字符串 "false" 判成 true —— 断言「只改一处」变成全量替换
        const replaceAll = sanitizeBool(args?.replace_all, 'replace_all', false)
        if (replaceAll.error) return replaceAll.error
        // ISSUE #327：影子上调用方给的仍是 UTF-8 字符串，先转成影子编码再匹配/替换
        const toShadow = lossy ? (v) => Buffer.from(v, 'utf8').toString('latin1') : (v) => v
        const oldT = toShadow(oldStr)
        const edit = applyEdit(text, oldT, toShadow(newStr), replaceAll.value)
        if (!edit.ok) {
          if (edit.reason === 'not-found') return 'ERROR: old_string 在文件中未找到（请先 file_read 精确复制原文）。'
          if (edit.reason === 'ambiguous') return `ERROR: old_string 出现 ${edit.count} 次（需 replace_all=true 或提供更长的唯一片段）。`
          return `ERROR: ${edit.message}`
        }
        const count = edit.count
        // ISSUE #198：old_string === new_string 时此前照样落盘并回「已修改 N 处」——
        // 磁盘内容一字未变，调用方（模型）据此认为修复已完成，后续验证也不会再跑。
        // 不落盘、不动 mtime，明确告知「无变化」。
        if (edit.text === text) {
          return `未改动 ${path.relative(cwd, abs) || abs}（old_string 与 new_string 相同，文件内容无变化）。`
        }
        // ISSUE #243：归一只是匹配口径，落盘不能把整个文件的换行风格刷掉。
        // ISSUE #238：更严重的是 Unicode 行分隔符 —— 若「整体写回归一后文本」，改一行会把文件里
        // 其它位置的 NEL/LS/PS 一并改掉（改 A 行导致 B 行内容变化）。所以只替换**命中区段**，
        // 区段两端按原文回填，未命中的字节原样保留。
        const next = replaceInDiskText(diskText, text, oldT, toShadow(newStr), replaceAll.value, crlfFile)
        // 影子里每字符 = 1 字节，latin1 编码原样还原；无损文件走 utf8 与旧行为逐字等价
        atomicWrite(abs, next, lossy ? 'latin1' : 'utf8')
        ctx.onFileWritten?.(abs)
        const note = lossy ? '文件不是合法 UTF-8，只替换了命中字节，其余字节原样保留。' : ''
        return `已修改 ${path.relative(cwd, abs) || abs}（${count} 处替换）。${note}`
      }
      case 'glob': {
        // ISSUE #62：只按路径/文件名找文件。grep 也能干（filesOnly），但那要先读内容，
        // 「这个测试文件在哪」这种问题不该付出逐行匹配的代价。
        const rawPattern = String(args?.pattern || '')
        if (!rawPattern) return 'ERROR: 缺少 pattern。'
        // ISSUE #199：`sub` 曾被 normalizeGlob 改写成 `*.sub`（「扩展名简写」规则），
        // 于是 `glob 'src'` 变成「找 .src 后缀的文件」—— 报「没有匹配」，用户以为目录不存在。
        // 单段模式若与工作目录里的目录同名，就按目录名模式处理（丢掉扩展名简写）。
        const pattern = isDirNamePattern(cwd, rawPattern) ? rawPattern : normalizeGlob(rawPattern)
        // v0.57.15（monkey R7）：`globHit` 走 matcher，负向分支（`!*.md`）按排除语义生效。
        // 入参用上面算好的 `pattern`（已做 #199 目录名判定），不是 rawPattern —— 否则 `sub`
        // 又会被扩展名简写归一成 `*.sub`，目录名命中归因整体失效。
        const re = isDirNamePattern(cwd, rawPattern) ? compileGlobMatcher(rawPattern, { literal: true }) : compileGlobMatcher(rawPattern)
        if (!re) return `ERROR: glob 非法：${rawPattern}`
        if (re.onlyNegative) {
          return `ERROR: glob「${rawPattern}」只有排除分支（以 ! 开头），没有可命中的正向模式。请写成"*.ts,!vendor/**"或另给 pattern。`
        }
        const maxRes = sanitizeInt(args?.max_results ?? args?.maxResults, { name: 'max_results', fallback: 100, max: 500 })
        if (maxRes.error) return maxRes.error
        const max = maxRes.value
        const ghRes = sanitizeBool(args?.includeHidden, 'includeHidden', false)
        if (ghRes.error) return ghRes.error
        const includeHidden = ghRes.value
        const rawPath = args?.path ? String(args.path).replace(/\\/g, '/') : ''
        const root = rawPath ? await safeJoin(cwd, rawPath) : path.resolve(cwd)
        if (!root) return 'ERROR: 路径越界或为空 —— 搜索范围必须位于工作目录内。'
        // ISSUE #97：与 file_read 同一道闸。glob 不读内容、只列路径，泄密面小得多，
        // 但外部目录软链接会把 cwd 外的**文件清单**交出去。
        // 同样必须在 existsSync / statSync / readdir 之前拦 —— 越界时只报错，不返回任何清单。
        if (realpathGuard(cwd, root).blocked) {
          return `ERROR: 搜索路径「${rawPath || '.'}」经符号链接解析后越出工作目录，已拒绝搜索。`
        }
        if (!fs.existsSync(root)) return `ERROR: 路径不存在：${rawPath || root}`
        const skipDirs = new Set(['node_modules', '.git', 'dist', 'out', '.next', 'build', 'coverage', '.cache'])
        const found = []
        let depthTruncated = 0 // ISSUE #165：命中深度上限的目录数（不静默）
        // ISSUE #199：glob 只列文件。`glob 'src'` / `glob 'utils*'` 最自然的意图是「找到那个目录」，
        // 但目录从不入结果，返回「没有匹配」—— 调用方据此判定「目录不存在」。
        // 这里单独收集「名字命中但未被列出」的目录，在结果里作为归因提示（不混进文件列表，
        // 因为下游会拿列表去 file_read）。
        const dirHits = []
        const walk = (dir, depth) => {
          if (found.length >= max) return
          if (depth > WALK_MAX_DEPTH) { depthTruncated++; return }
          let list = []
          try { list = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
          list.sort((a, b) => String(a.name).localeCompare(String(b.name)))
          for (const e of list) {
            if (found.length >= max) return
            const full = path.join(dir, e.name)
            if (e.isDirectory()) {
              if (skipDirs.has(e.name)) continue
              if (!includeHidden && e.name.startsWith('.')) continue
              const drel = path.relative(root, full).split(path.sep).join('/')
              if (re.test(drel) || re.test(e.name)) dirHits.push(path.relative(cwd, full).split(path.sep).join('/'))
              walk(full, depth + 1)
            } else if (e.isFile()) {
              if (e.name.length > 200) continue
              const rel = path.relative(root, full).split(path.sep).join('/')
              if (globHit(re, rel, e.name)) found.push(path.relative(cwd, full).split(path.sep).join('/'))
            }
          }
        }
        if (fs.statSync(root).isFile()) {
          const rel = path.relative(cwd, root).split(path.sep).join('/')
          if (globHit(re, path.basename(root), path.basename(root))) found.push(rel)
        } else {
          walk(root, 0)
        }
        const depthNote = depthTruncated
          ? `${depthTruncated} 个目录超过 ${WALK_MAX_DEPTH} 层未进入（结果可能不全）`
          : ''
        const dirNote = dirHits.length
          ? `${dirHits.length} 个目录名命中但未列出（glob 只返回文件）：${dirHits.slice(0, 5).join('、')}${dirHits.length > 5 ? ' 等' : ''}`
          : ''
        if (!found.length) {
          const why = [
            dirNote ? `${dirNote}；要找目录请用 ls 或 ${dirHits[0]}/**` : '',
            includeHidden ? '' : '隐藏目录（以 . 开头）默认不搜，需要时加 includeHidden=true',
            depthNote
          ].filter(Boolean)
          return clampOutput(`没有匹配「${pattern}」的文件。${why.length ? `\n（${why.join('；')}）` : ''}`)
        }
        const globHead = `找到 ${found.length} 个文件${found.length >= max ? `（已达 max_results=${max} 上限）` : ''}`
        return clampWithMeta(`${globHead}\n${found.map(escapeCtlPath).join('\n')}`, [depthNote, dirNote])
      }
      case 'grep': {
        const rawPattern = String(args?.pattern || '')
        if (!rawPattern) return 'ERROR: 缺少 pattern。'
        // ISSUE #224：布尔参数不再 `!!` 取真值 —— 字符串 "false" 会被判成 true（参数静默反转）
        const literalRes = sanitizeBool(args?.literal, 'literal', false)
        if (literalRes.error) return literalRes.error
        const literal = literalRes.value
        const pattern = literal ? rawPattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : rawPattern
        // v0.57.0（monkey 修复）：静态拒绝嵌套量词（(a+)+ / (a*)* 等）——
        // 这类正则在单行上就是指数级回溯，同步执行无法被时间预算抢占，必须提前拒收。
        if (!literal && looksNestedQuantifier(pattern)) {
          return 'ERROR: 正则包含嵌套量词（形如 (a+)+ / (a*)*），存在灾难性回溯（ReDoS）风险，已拒绝。请改写为等价的无嵌套量词表达式（或用 literal=true 走纯文本搜索）。'
        }
        // 与 GUI 侧 tools/grep.ts 同一契约：默认大小写不敏感（历史行为），可显式关掉
        // ISSUE #224：原写法 `!!args.ignoreCase` 在 `ignoreCase: "false"` 时为 true —— 断言静默反转
        const icRes = sanitizeBool(args?.ignoreCase, 'ignoreCase', true)
        if (icRes.error) return icRes.error
        const ignoreCase = icRes.value
        // ISSUE #222：统一走 compileSearchRegex（优先 u 标志），u 下非法时回退并留 note
        const compiled = compileSearchRegex(pattern, ignoreCase)
        if (!compiled.re) return compiled.error
        const re = compiled.re
        const reFlags = compiled.flags
        // v0.57.15（monkey R7）：静态拒绝只认「嵌套量词」一家，交替歧义族（(a|aa)+$）能完整穿透。
        // 补一层金丝雀实测（在首次匹配的 worker 往返内完成，不额外付启动成本）：
        // 32 字符规模下即超预算的，判为灾难级直接拒收。
        // ISSUE #216：归因里显示「用户写的 glob」，不是 normalizeGlob 之后的内部形态
        // （旧输出 `glob「src」` 报成 `glob「*.src」`，把「目录名简写」说成「扩展名筛选」）。
        const globUser = args?.glob ? String(args.glob) : ''
        const glob = globUser ? normalizeGlob(globUser) : ''
        // Monkey20：glob 支持 `!` 负向分支（如 "*.ts,!vendor/**"）；只有排除分支时报结构化错误
        const globMatcher = glob ? compileGlobMatcher(globUser) : null
        if (glob && !globMatcher) return `ERROR: glob 非法：${args.glob}`
        if (globMatcher?.onlyNegative) {
          return `ERROR: glob「${globUser}」只有排除分支（以 ! 开头），没有可命中的正向模式。请写成"*.ts,!vendor/**"或用 exclude 参数。`
        }
        const excludeRe = args?.exclude ? globToRegExp(normalizeGlob(String(args.exclude))) : null
        // ISSUE #241：filesOnly 返回的是**文件条数**，与「命中条数」不同量纲 —— 上限按文件量纲
        // 对齐 glob（500）。旧实现一律按 200 静默截断，且 grep 侧连钳制提示都没有。
        const foResPre = sanitizeBool(args?.filesOnly, 'filesOnly', false)
        if (foResPre.error) return foResPre.error
        const GREP_MAX_RESULTS_LINES = 200
        const GREP_MAX_RESULTS_FILES = 500
        const maxCap = foResPre.value ? GREP_MAX_RESULTS_FILES : GREP_MAX_RESULTS_LINES
        const maxRes = sanitizeInt(args?.max_results ?? args?.maxResults, { name: 'max_results', fallback: 100, max: maxCap })
        if (maxRes.error) return maxRes.error
        const max = maxRes.value
        const maxClamped = args?.max_results !== undefined && args?.max_results !== null && args?.max_results !== ''
          && Math.floor(Number(args.max_results)) > maxCap
        // ISSUE #226：未在 schema 声明的入参此前静默生效/静默丢弃（`maxResults` 驼峰别名被悄悄当成
        // `max_results`，写错成 `max_results_count` 则当没写）。accepted 说明「按什么理解」，
        // ignored 说明「没认」，两者都不改变执行，只是不再让调用方以为参数生效了。
        const aliasNotes = []
        if (args?.maxResults !== undefined && args?.max_results === undefined) {
          aliasNotes.push('maxResults 不是正式参数名，已按 max_results 接受（schema 声明为 max_results）')
        }
        const grepKnown = new Set([
          'pattern', 'path', 'glob', 'ignoreCase', 'literal', 'context', 'filesOnly',
          'includeHidden', 'exclude', 'max_results', 'maxResults'
        ])
        const ignoredArgs = Object.keys(args || {}).filter((k) => !grepKnown.has(k))
        // ISSUE #207：`sanitizeCount` 缺陷面的最后一个调用点。旧写法 `Number(x) || 0` 把 "abc" 当 0、
        // `Math.max(0, …)` 把 -3 当 0、上限钳制不告知 —— 与 #184/#186 同族，属「静默改写」。
        // ISSUE #223：`context: 1.9` 曾被 Math.floor 静默按 1 执行，现在报错
        const ctxRes = sanitizeInt(args?.context, { name: 'context', fallback: 0, max: GREP_CONTEXT_MAX })
        if (ctxRes.error) return ctxRes.error
        const context = ctxRes.value
        const contextClamped = args?.context !== undefined && args?.context !== null && args?.context !== '' && Math.floor(Number(args.context)) > GREP_CONTEXT_MAX
        const filesOnly = foResPre.value
        const hdRes = sanitizeBool(args?.includeHidden, 'includeHidden', false)
        if (hdRes.error) return hdRes.error
        const includeHidden = hdRes.value
        const skipDirs = new Set(['node_modules', '.git', 'dist', 'out', '.next', 'build', 'coverage', '.cache'])
        // 单文件直接搜：老实现只走 walk(cwd) —— 传 `path: 'src/app.ts'` 时会去「遍历一个文件」，
        // readdir 失败被吞掉，返回「没有匹配」。这是同一个假阴性家族里最容易被当成「代码没了」的一支。
        const rawPath = args?.path ? String(args.path).replace(/\\/g, '/') : ''
        const root = rawPath ? await safeJoin(cwd, rawPath) : path.resolve(cwd)
        if (!root) return 'ERROR: 路径越界或为空 —— 搜索范围必须位于工作目录内。'
        if (!fs.existsSync(root)) return `ERROR: 路径不存在：${rawPath || root}`
        const hits = []
        // v0.57.0（monkey 修复）：总时间预算 —— 灾难性回溯正则（如 (a+)+$）单行就能挂死
        // 事件循环，--timeout 也救不了；预算内强制返回已收集结果。
        const budgetMs = Number(ctx?.grepTimeBudgetMs) || GREP_TIME_BUDGET_MS
        const startedAt = Date.now()
        let budgetExceeded = false
        let redoSafeAbort = null // 匹配超时（疑似 ReDoS）时的取证信息
        let redoCanaryReject = null // 金丝雀判定为灾难级时的说明（整次 grep 终止）
        let skippedBinary = 0
        // ISSUE #203：`.min.js` 与超长文件名此前无声 continue —— 与 #192 同一家族，只有它接了归因。
        let skippedMinified = 0
        let skippedLongName = 0
        // ISSUE #204：exclude 把候选全排掉时结果只剩「没有匹配」，不提是被 exclude 排掉的。
        let excludedFiles = 0
        let skippedOversize = 0 // ISSUE #192：超过单文件读取上限而未读的文件数
        let longLineFiles = 0 // ISSUE #153：含超长行、走了窗口匹配的文件数

        /** 「没搜到」必须带归因，否则调用方会把假阴性当结论 */
        const missNote = (why) => (why.length ? `\n（${why.join('；')}）` : '')

        // ISSUE #243：金丝雀挂在 searchOneFile → runMatch 里，候选为 0 时整条预检不跑。
        // 记一下真正进入匹配的文件数，收尾时按需补一次空跑预检。
        let matchedFiles = 0

        // 单文件：直接读、直接匹配
        const searchOneFile = async (abs, relLabel) => {
          let text
          try {
            const st = fs.statSync(abs)
            if (!st.isFile()) return
            // ISSUE #192：超限文件此前无声 return —— 搜不到时归因里不提，
            // 调用方把「大文件没读」当成「确实没有」。与 skippedBinary 同口径计数并在结果里说明。
            if (st.size > GREP_MAX_FILE_BYTES) { skippedOversize++; return }
            text = fs.readFileSync(abs, 'utf8')
            // ISSUE #197：只探前 1KB 的 NUL —— 「文本头 + 二进制尾」的文件（拼接日志、
            // 二进制协议抓包）会被当成文本搜，命中乱码行，二进制计数也不计它。
            // 改为全文扫描：readFileSync 已按 utf8 解码，这里只是在字符串上 indexOf。
            if (text.includes('\u0000')) { skippedBinary++; return }
          } catch { return }
          matchedFiles++
          const lines = normalizeLinesForGrep(text)
          // ISSUE #177 续：单次匹配的超时按**剩余总预算**取，不再固定 750ms ——
          // 满载下一行 8191 字符 × 120 个窗口本身就要 700ms+，固定窗会让正常正则被误标「结果不完整」。
          // 真正的兜底是主线程的 worker.terminate()（见 runMatch）。
          const m = await runMatchWindows(pattern, lines, () => Math.max(1, budgetMs - (Date.now() - startedAt)), reFlags)
          if (m.ok === false) {
            if (m.reason === 'canary') { redoCanaryReject = m.message; return }
            if (m.reason === 'timeout') redoSafeAbort = { file: abs, message: m.message }
          }
          if (m.truncatedLongLines) longLineFiles++
          const matched = m.matched || []
          if (filesOnly) {
            if (matched.length) hits.push(escapeCtlPath(relLabel))
            return
          }
          for (const i of matched) {
            if (hits.length >= max) return
            if (context > 0) {
              const block = []
              for (let k = Math.max(0, i - context); k < i; k++) block.push(`${escapeCtlPath(relLabel)}-${k + 1}- ${lines[k].trim().slice(0, 200)}`)
              block.push(`${escapeCtlPath(relLabel)}:${i + 1}: ${snippetAround(lines[i], pattern, reFlags)}`)
              for (let k = i + 1; k <= Math.min(lines.length - 1, i + context); k++) {
                block.push(`${escapeCtlPath(relLabel)}-${k + 1}- ${lines[k].trim().slice(0, 200)}`)
              }
              hits.push(block.join('\n'))
            } else {
              hits.push(`${escapeCtlPath(relLabel)}:${i + 1}: ${snippetAround(lines[i], pattern, reFlags)}`)
            }
          }
          if (m.reason === 'budget') budgetExceeded = true
        }

        // ISSUE #216：这次 grep 是否点名要搜这个文件（glob 命中它 / 它是 path 直指）
        const namedByUser = (name) => {
          if (rawPath && path.basename(rawPath) === name) return true
          return !!globMatcher && globMatcher.test(name, name)
        }
        let depthTruncated = 0 // ISSUE #165：命中深度上限的目录数（不静默）
        // ISSUE #218-C：拿到 max 条就整段 return —— 后面的文件**一个都没读**。
        // 因此「N 个文件超限未读」在此场景下恒为 0，调用方还会以为剩余文件都搜过了。
        let maxHitStopped = false
        const walk = async (dir, depth) => {
          if (hits.length >= max) { maxHitStopped = true; return }
          if (budgetExceeded || redoSafeAbort || redoCanaryReject) return
          if (depth > WALK_MAX_DEPTH) { depthTruncated++; return }
          let list = []
          try { list = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
          list.sort((a, b) => String(a.name).localeCompare(String(b.name)))
          for (const e of list) {
            if (hits.length >= max) { maxHitStopped = true; return }
            if (budgetExceeded || redoSafeAbort || redoCanaryReject) return
            if (Date.now() - startedAt > budgetMs) { budgetExceeded = true; return }
            const full = path.join(dir, e.name)
            if (e.isDirectory()) {
              if (skipDirs.has(e.name)) continue
              if (!includeHidden && e.name.startsWith('.')) continue
              await walk(full, depth + 1)
            } else if (e.isFile()) {
              // ISSUE #216：用户用 glob / path 明确点名要搜的压缩产物，不该再被默认跳过。
              // 旧实现无条件跳过，于是 `glob:'*.min.js'` 的回复里同时出现「glob 下没有文件命中」
              // 与「1 个 .min.js 未搜」—— 两句自相矛盾。
              if (e.name.endsWith('.min.js') && !namedByUser(e.name)) { skippedMinified++; continue }
              if (e.name.length > 200) { skippedLongName++; continue }
              const rel = path.relative(root, full).split(path.sep).join('/')
              // glob / exclude 都在**读文件之前**判定：老实现是"先取满再过滤"，
              // 于是 max_results 会被无关文件吃掉，最后返回「没有匹配」。
              if (globMatcher && !globMatcher.test(rel, e.name)) continue
              if (excludeRe && globHit(excludeRe, rel, e.name)) { excludedFiles++; continue }
              await searchOneFile(full, path.relative(cwd, full).split(path.sep).join('/'))
            }
          }
        }

        let rootStat
        try { rootStat = fs.statSync(root) } catch { return `ERROR: 路径不存在：${rawPath}` }
        if (rootStat.isFile()) {
          if (globMatcher && !globMatcher.test(path.basename(root), path.basename(root))) {
            return `没有匹配「${pattern}」的结果。${missNote([`文件 ${rawPath} 不匹配 glob「${globUser}」`])}`
          }
          await searchOneFile(root, path.relative(cwd, root).split(path.sep).join('/'))
        } else {
          await walk(root, 0)
        }

        // ISSUE #243：一个候选文件都没进入匹配（空目录 / 全被 glob·exclude 排掉 / 全是二进制 /
        // 全部超限 / 全是 .min.js）时，金丝雀一次都没跑过。静态闸只认嵌套量词，
        // 交替歧义族（(a|aa)+$）全靠金丝雀兜底 —— 不补这一步，同一 pattern 在空目录里会被
        // 放行成「没有匹配」，调用方无法据回执判断正则是否安全。
        if (!redoCanaryReject && matchedFiles === 0 && !literal && !budgetExceeded && !redoSafeAbort) {
          if (await canaryRejected(pattern, reFlags)) {
            redoCanaryReject = '金丝雀预检（本次无候选文件，按空输入补跑）判定为灾难级'
          }
        }
        if (redoCanaryReject) {
          return `ERROR: 该正则在小规模输入上即出现指数级回溯（灾难性回溯 ReDoS 风险），已拒绝执行，避免挂死进程。${redoCanaryReject}。请改写模式（如消除交替歧义 / 加锚点 / 收窄字符类）。`
        }
        const notes = []
        // ISSUE #222：语法降级必须可见，否则「\p{L} 不命中」会被当成「确实没有」
        if (compiled.note) notes.push(compiled.note)
        if (budgetExceeded) notes.push(`grep 时间预算 ${Math.round(budgetMs / 1000)}s 已用完，结果可能不全；请缩小 pattern 或加 glob`)
        if (redoSafeAbort) {
          // 明确告知模型：这不是「没搜到」，而是「该正则不安全被中止」——避免模型把缺结果误读成结论
          notes.push(`中止：${path.relative(cwd, redoSafeAbort.file)} 的匹配 ${redoSafeAbort.message}；结果不完整，请改写 pattern`)
        }
        // ISSUE #153：长行按窗口匹配 —— 必须告知调用方，否则「没搜到」又变成静默结论
        if (longLineFiles) {
          notes.push(`${longLineFiles} 个文件含 >${GREP_MAX_LINE} 字符的超长行，已按窗口匹配（窗口边界上的跨窗口多字符模式可能漏匹配）`)
        }
        // ISSUE #165：深度上限必须告知，否则「没搜到」又变成静默结论
        if (depthTruncated) notes.push(`${depthTruncated} 个目录超过 ${WALK_MAX_DEPTH} 层未进入（结果可能不全）`)
        if (!hits.length) {
          const why = []
          if (glob) why.push(`glob「${globUser}」下没有文件命中该模式`)
          if (skippedBinary) why.push(`${skippedBinary} 个二进制文件未读`)
          // ISSUE #192：超限文件必须归因 —— 与「没搜到」区分开
          if (skippedOversize) why.push(`${skippedOversize} 个文件超过单次读取上限 ${Math.round(GREP_MAX_FILE_BYTES / 1024 / 1024)}MB 未读，命中可能在其中（请缩小 path 或用 file_read 分段核查）`)
          // ISSUE #203 / #204：跳过与排除都要进归因，否则「被跳过」会被读成「不存在」
          if (skippedMinified) why.push(`${skippedMinified} 个 .min.js 压缩产物未搜（如需搜指定文件，用 path 直接指向它，或让 glob 点名该文件）`)
          if (skippedLongName) why.push(`${skippedLongName} 个文件名超过 200 字符未搜`)
          if (excludedFiles) why.push(`exclude「${args?.exclude}」排除了 ${excludedFiles} 个文件`)
          if (!includeHidden) why.push('隐藏目录（以 . 开头）默认不搜，需要时加 includeHidden=true')
          if (ignoredArgs.length) why.push(`未识别的参数 ${ignoredArgs.join(' / ')} 已忽略（可用参数：${[...grepKnown].join(' / ')}）`)
          return clampOutput(`没有匹配「${pattern}」的结果。${missNote(why.concat(aliasNotes, notes))}`)
        }
        // ISSUE #192：有命中时同样要报「N 个文件超限未读」—— 结果不完整不等于没错
        if (skippedOversize) notes.push(`${skippedOversize} 个文件超过单次读取上限 ${Math.round(GREP_MAX_FILE_BYTES / 1024 / 1024)}MB 未读，命中可能不全`)
        if (skippedMinified) notes.push(`${skippedMinified} 个 .min.js 压缩产物未搜`)
        if (skippedLongName) notes.push(`${skippedLongName} 个文件名超过 200 字符未搜`)
        if (excludedFiles) notes.push(`exclude 排除了 ${excludedFiles} 个文件`)
        // ISSUE #218-C：命中数触顶时，未访问的文件既没进 skipped* 计数，也没被提及 ——
        // 「没搜到」和「没搜」必须分开。这条要排在最前，它决定了本次结果能不能当结论用。
        if (maxHitStopped) notes.unshift(`已达 max_results=${max}，其余文件未搜索，结果不完整（需要全量请缩小 path/glob 或调大 max_results）`)
        // ISSUE #207：钳到上限要显式告知，与 #190（timeout 抬升可见）同口径
        if (contextClamped) notes.push(`context 已从请求的 ${Math.floor(Number(args.context))} 钳到上限 ${GREP_CONTEXT_MAX}`)
        // ISSUE #241：钳到上限要显式告知（同 #207 context / #190 timeout）
        if (maxClamped) notes.push(`max_results 已从请求的 ${Math.floor(Number(args.max_results))} 钳到上限 ${maxCap}（filesOnly 按文件条数计）`)
        if (ignoredArgs.length) notes.push(`未识别的参数 ${ignoredArgs.join(' / ')} 已忽略（可用参数：${[...grepKnown].join(' / ')}）`)
        notes.push(...aliasNotes)
        const head = `命中 ${hits.length} ${filesOnly ? '个文件' : '条'}${hits.length >= max ? `（已达 max_results=${max} 上限）` : ''}`
        // ISSUE #218：归因不能混进正文再裁剪，否则 200 条 × context 场景下整条被切掉
        return clampWithMeta(`${head}\n${hits.join('\n')}`, notes)
      }
      case 'run_command': {
        const command = String(args?.command || '').trim()
        if (!command) return 'ERROR: 缺少 command。'
        // ISSUE #98 / #100：危险门必须**先于**权限门。
        // ensureWritePermission 第一行就是 `if (ctx.yolo) return true`，放在它后面等于没加 ——
        // --yolo 表达的是「授权日常读写」，不是「授权不可逆破坏」，这两件事不能合并成一道门。
        // 「算不算危险」取值于 src/shared/toolcore/danger.ts（与桌面端同一份实现）；
        // 「为什么危险」的成因文案仍由 cli/lib/danger.mjs 给，两边不重复维护规则。
        // 无头模式下问不了人，「问不了」的正确处置是拒绝并告知原因，不是放行。
        if (isDangerous(command, process.platform === 'win32' ? 'win32' : 'unix')) {
          const warn = `危险命令（${dangerReason(command) || '不可逆或远程执行'}）：${command.slice(0, 80)}`
          if (!ctx.ask) return `ERROR: ${warn} —— 无头模式不做二次确认，本次未执行。若确需执行，请在交互模式人工确认。`
          if (!(await ctx.ask(warn))) return 'ERROR: 用户拒绝执行危险命令（已拦截）'
        } else if (!(await ensureWritePermission(ctx, `执行命令：${command.slice(0, 80)}`))) {
          return 'ERROR: 用户未授权执行命令（无头模式请加 --yolo 自动授权全部工具）。'
        }
        // v0.57.0（monkey 修复）：单命令超时被总时限（--timeout）钳制 ——
        // 否则"总时限只剩 1 分钟 + 命令要跑 10 分钟"会把任务拖穿到 4 之外的状态。
        // ISSUE #156：`timeout` 是历史写法，之前被静默忽略（落到默认 120s），现在认它为别名
        // ISSUE #213：timeout 走 sanitizeTimeout —— 与 #184/#186/#207/#210 同一口径。
        // 旧写法 normalizeTimeout 把 "abc" / -5 静默回落成 120s，调用方按自己给的 5s 编排时序。
        const rawTimeout = args?.timeout_ms ?? args?.timeout
        const toRes = sanitizeTimeout(rawTimeout)
        if (toRes.error) return toRes.error
        const requested = toRes.value
        let timeoutMs = requested
        // ISSUE #161：旧实现用 Math.max(1000, remaining) 把剩余时间**放大**到 1s ——
        // 总时限只剩 800ms 时命令会跑到 1000ms 才被杀，越过 deadline。
        // 「是否被总时限钳制」原先靠 `timeoutMs < requested` 事后推断，同样不可靠；
        // 现在改成显式布尔值，不靠两次独立计算的数值关系猜。
        let clampedByDeadline = false
        if (Number.isFinite(Number(ctx?.deadlineMs))) {
          const remaining = Number(ctx.deadlineMs) - Date.now()
          if (remaining <= 0) return 'ERROR: 任务总时限（--timeout）已到，不再执行新命令。'
          const cap = Math.max(1, Math.round(remaining))
          timeoutMs = Math.min(requested, cap)
          clampedByDeadline = timeoutMs < requested || remaining < 1000
        }
        const r = await runShell(command, cwd, timeoutMs).promise
        // ISSUE #155：`code` 为 null（被信号杀掉）时不能渲染成 exit=0 —— 那与「成功且无输出」无法区分。
        const codeText = r.code === null || r.code === undefined ? `null${r.signal ? `（signal ${r.signal}）` : ''}` : String(r.code)
        // ISSUE #161：「被中止」+「总时限」是既有契约（cli.monkey3 I4 断言），
        // 同时保留 ISSUE #155 引入的「上限 Nms」信息。
        // ISSUE #190：normalizeTimeout 有 1s 下限，请求 300ms 会被抬到 1000ms。
        // 下限本身保留（更短的时间片杀进程不可靠），但**抬升必须可见** ——
        // 否则调用方按「300ms 应该返回」编排时序，实际多等了 700ms，且结果里的上限值也对不上。
        const rawRequested = Number(rawTimeout)
        const raisedFrom = Number.isFinite(rawRequested) && rawRequested > 0 && rawRequested < 1000 ? Math.round(rawRequested) : 0
        const clampNote = toRes.clamped && !clampedByDeadline ? `，已从请求的 ${Math.round(Number(rawTimeout))}ms 钳到上限 ${requested}ms` : ''
        const raiseNote = raisedFrom ? `，已从请求的 ${raisedFrom}ms 抬到 ${timeoutMs}ms` : clampNote
        const why = r.timedOut
          ? clampedByDeadline
            ? `（受任务总时限钳制，已被中止；上限 ${timeoutMs}ms，单命令请求 ${requested}ms 未用满）`
            : `（命令超时被中止，上限 ${timeoutMs}ms${raiseNote}）`
          : ''
        const head = `exit=${codeText}${why}`
        return clampOutput(`${head}\n--- stdout ---\n${r.stdout || '(空)'}\n--- stderr ---\n${r.stderr || '(空)'}`)
      }
      default:
        return `ERROR: unknown tool ${name}`
    }
  } catch (e) {
    return `ERROR: ${e?.message || String(e)}`
  }
}

/**
 * 写权限门：yolo 直接过；交互模式走 ask 回调；无头无 yolo 一律拒绝。
 * ISSUE #1685（R-c）：无头缺 ask 时 runAgent 会在调用本工具前就「快速拒绝」整个任务
 * （见 agent.mjs / PERMISSION_TOOLS），这里的拒绝文案仍是兜底（直接调 executeTool 的调用方）。
 */
async function ensureWritePermission(ctx, what) {
  if (ctx.yolo) return true
  if (ctx.ask) return ctx.ask(what)
  return false
}

/**
 * v0.57.15（monkey R7）：grep 的「安全匹配器」——把正则执行放进可终止的 worker 线程。
 *
 * 为什么必须用 worker：`RegExp.prototype.test` 是**同步**的，V8 不提供中断点。
 * 事件循环上的 setTimeout / deadlineMs / GREP_TIME_BUDGET_MS 全部无法抢占它 ——
 * 此前 `GREP_TIME_BUDGET_MS=5000` 形同虚设：预算检查只发生在「行循环之间」，
 * 一旦某一行进入灾难性回溯就再也回不到检查点（实测 (a|aa)+$ 在 8191 字符上永不返回）。
 * `worker.terminate()` 会销毁该线程的 V8 实例，是唯一能把控制权抢回来的手段。
 *
 * 为控制成本，**一次 worker 往返同时完成「金丝雀预检 + 全量匹配」**：
 * worker 启动约 25ms，若拆成两次往返会让高频小文件场景付出双倍固定开销。
 */

/**
 * worker 线程源码：常驻服务，按消息处理「金丝雀 + 全量匹配」两段。
 * 常驻的意义：worker 启动约 30ms，而 grep 在一次会话里会被反复调用
 * （monkey fuzz 150 轮就是 150 次调用）—— 每次新建 worker 会让固定成本压垮短小任务。
 * 常驻后：启动成本只付一次，后续每次匹配只付消息往返（亚毫秒）。
 * 遇灾难性回溯时主线程 terminate 掉该实例，下次调用自动重建（自愈）。
 */
const WORKER_SOURCE = `
const { parentPort } = require('node:worker_threads');

/** 单次 re.test 的实测毫秒（hrtime，亚毫秒精度） */
function timeTest(re, s) {
  const t0 = process.hrtime.bigint();
  re.test(s);
  return Number(process.hrtime.bigint() - t0) / 1e6;
}

/**
 * ISSUE #122：单次读数在 CPU 争抢时会被切片插队（实测普通字面量读到 0.5~1.7ms）。
 * 一档测 5 遍取**中位数**：毛刺只抬高个别遍，中位数落回真实量级。
 *
 * ISSUE #142：仍然会翻红（实测 vitest 场景 2/6）。原因是每遍取的是**12 个样本的最坏值**，
 * 而 hrtime 读的是 CLOCK_MONOTONIC —— 进程被整段切走时读数照样累积墙钟，
 * 一次 ≥0.5ms 的停顿就能让某一遍的最坏值越过绝对闸，再被中位数「保」成代表值。
 * 现在改为 5 遍各自的最坏值取中位数**之外**，再要求「极端读数」出现两次以上才算数：
 * 单次停顿只污染 1 遍，真灾难态每遍都爆。返回 { value, slowRounds }。
 */
function medianOf(re, samples, absMs) {
  const rounds = [];
  for (let r = 0; r < 5; r++) {
    let w = 0;
    for (let i = 0; i < samples.length; i++) {
      const ms = timeTest(re, samples[i]);
      if (ms > w) w = ms;
    }
    rounds.push(w);
  }
  const sorted = rounds.slice().sort((a, b) => a - b);
  return { value: sorted[2], slowRounds: sorted.filter((v) => v >= absMs).length };
}

/**
 * ISSUE #177 续：阶梯是否**稳定**增长（相邻两档每一段涨幅都 ≥ growth，允许一段不达标）。
 * 这是唯一与机器速度无关的 ReDoS 证据 —— 回溯量随输入长度指数累积，每加 4 个字符都翻倍；
 * 正常正则随长度几乎不变，满载时单次切片停顿只会让某一档暴涨、下一档回落，过不了「每段都涨」。
 * 实测（load 21）：正常正则 0.0014→0.0030→0.0052→0.0079→0.9637（末段暴涨）→ 不判；
 * (a|aa)+$ 族每一段都 ≥2× → 判。
 */
/**
 * ISSUE #177 续：本 worker 的「一次调度停顿」量级。
 * 自旋 3×TICK_MS 的忙等，实测耗时 - 名义耗时的差值就是被切走的时长。
 * 满载实测：3ms 自旋可能读到 6~20ms → 停顿量级 3~17ms，与误伤的越阈读数同数量级。
 */
let _stallMs = -1;
/**
 * ISSUE #142：调度停顿量级只能往大了取，绝不能缓存「这次没停顿 = 0ms」。
 * 旧实现把第一次自旋的结果永久缓存：worker 空闲时自旋一次读到 ~0ms，
 * 之后即使满载（8 路忙循环）schedulingLike(ms) 也退化成 ms <= 0，
 * 一次 1.27ms 的切片停顿直接把普通正则打成 ReDoS。现在每次取历史最大值，
 * 同一进程内被切片一次后，后续判定都按「已知最坏停顿」放行。
 */
function spinFloorMs() {
  const NOMINAL = 3;
  const t0 = process.hrtime.bigint();
  const end = Number(t0) / 1e6 + NOMINAL;
  while (Number(process.hrtime.bigint()) / 1e6 < end) { /* 自旋 */ }
  const actual = Number(process.hrtime.bigint() - t0) / 1e6;
  _stallMs = Math.max(_stallMs, Math.max(0, actual - NOMINAL));
  return _stallMs;
}

/** 越阈读数是否落在「一次调度停顿」的量级内（是 → 判为噪声，不算灾难级） */
function schedulingLike(ms) {
  return ms <= spinFloorMs() * 2;
}

function steadyGrowth(history, growth, floorMs = 0) {
  // ISSUE #2129：只在**已起量**的档位之间评估单调增长。
  // 最短几档（8/12/16 字符）读数在 0.003~0.06ms，比值完全由亚毫秒噪声支配 ——
  // 实测 1200 次判定抓到 8 次真漏判，全部是「24 字符档已 3~4ms、5 遍全越阈，
  // 却因某个低档位段落 <2×（甚至下降）导致 steady=false，把绝对闸与成长闸一起否决」。
  // 低于 floorMs 的档位不参与判定；起量档不足 2 个时维持原判（false，不定罪）。
  const up = floorMs > 0 ? history.filter((v) => v >= floorMs) : history;
  if (up.length < 2) return false;
  let rises = 0;
  for (let i = 1; i < up.length; i++) if (up[i] / Math.max(up[i - 1], 1e-6) >= growth) rises++;
  // ISSUE #1046（R129）：不再允许缺段。真灾难态是「每加 4 字符都翻倍」，一段不缺；
  // 允许一段不达标原本是为了兼容「最短档还没起量」，但起量与否已由 growthFloorMs 前置管住，
  // 留着这条口子只会让正常正则的 1.3~1.9×/段 + 一次抖动凑成 2× 漏过去。
  return rises >= up.length - 1;
}


parentPort.on('message', (msg) => {
  const { id, pattern, lines, poison, budgetMs, thresholds, flags } = msg;
  let re;
  try { re = new RegExp(pattern, flags || ''); }
  catch (e) { parentPort.postMessage({ id, ok: false, message: '正则非法：' + (e && e.message) }); return; }

  // 第一段：金丝雀 —— 长度逐档加长（8 → 12 → 16 → 20 → 24 字符），每档各自一组毒输入，
  // 读出「最坏单次耗时」。绝对闸与成长闸都在这里当场判，命中即返回，不再往上加长度。
  // 判在 worker 内而不是主线程：避免多一次往返，也避免主线程为了判定再持有一份阶梯状态。
  const ladder = poison || [];
  const TICK_MS = thresholds.tickMs || 1; // 内核时间片：低于它的计时读数不可分辨
  // ISSUE #88：亚毫秒计时的抖动。
  // 实测（3 次独立进程）字面量 'foo' 在第 12 档最坏耗时 0.0004~0.0006ms，
  // 第 20/24 档却偶发 0.0025~0.0031ms —— 输入更长而耗时翻 5 倍，物理上不可能，
  // 纯属定时器噪声。旧实现拿「最坏值」直接算成长比，0.0006→0.0031 被判 5.2× 灾难级，
  // 22 条常见正则里随机误伤一条（只在全量跑、机器有负载时复现）。
  // 这里给「本档代表值」加下限：极小档位的实测值不足 floor 的一半时按 floor 计 ——
  // 抖动只会让值**变大**，取 floor 是保守方向（宁可少报也不误伤）。
  // 注意：这里中位数取的是「**本遍最坏值**跨 5 遍的中位数」，不是「54 个样本的中位数」。
  // 后者会抹平阶梯陡度 —— 灾难正则的每个毒样本都会爆，但「爆」不等于「等价地慢」
  // （(a|aa)+$ 在 16 字符上 0.13ms、20 字符上才 40ms），阶梯就废了（实测 5 条用例翻红）。
  let curWorst = 0;
  // ISSUE #177：成长闸必须用**未钳制**的实测代表值做分子/分母。
  // noiseFloor 只服务于绝对闸；一旦把它混进比值，亚微秒档的 4µs 抖动就能算出 2×。
  // prevRaw 只在上一档 ≥ minMs 时保留，否则下一档直接跳过成长判定。
  let prevRaw = 0;
  const rawHistory = []; // 各档未钳制代表值，供「阶梯是否稳定增长」判定（见 ISSUE #177 续）
  // ISSUE #122（monkey v0.60.2）：逐档读「计时读数」而不是「计时毛刺」。
  // 旧实现每档 N 个样本各测**一次**取最坏值 —— 单次读数在争抢 CPU 时会被切片插队，
  // 把普通正则读到 0.5~1.7ms（实测满载 8 路忙循环下普通字面量 0.4%、邮箱正则 22% 被误判）。
  // 现在每档测 5 遍取中位数做代表值（medianOf）。
  for (let g = 0; g < ladder.length; g++) {
    const samples = ladder[g].samples; // 每档只带本档新样本（累加会导致旧档最大值淹没新档）
    let worst = 0;
    for (let i = 0; i < samples.length; i++) {
      let ms = timeTest(re, samples[i]);
      if (ms >= budgetMs) {
        // ISSUE #1929：单次读数越预算先复测一次。这是整条金丝雀里唯一没有噪声对照的判定，
        // 而 hrtime 读的是墙钟 —— 一次调度停顿就能把普通正则读到预算线以上（PR #1927 云端
        // 满载时字面量 foo 被误判）。真灾难态在同一输入上复测必然同样越线，停顿则不会连着来两次。
        ms = timeTest(re, samples[i]);
      }
      if (ms > worst) worst = ms;
      if (worst >= budgetMs) { // 单条就超过调用方预算 → 不必再测
        parentPort.postMessage({ id, ok: false, reason: 'canary', message: '绝对闸：' + worst.toFixed(1) + 'ms @ ' + ladder[g].len + ' 字符', worstMs: worst, worstLen: ladder[g].len });
        return;
      }
    }
    const med = medianOf(re, samples, thresholds.absMs);
    worst = med.value;
    rawHistory.push(worst);
    curWorst = Math.max(worst, thresholds.noiseFloorMs || 0);
    // 绝对闸（ISSUE #142 / #177 续）：0.5ms 越阈只是「可疑」，不能单独定罪。
    // 0.5ms 已在满载的调度粒度内（实测 load 20 时内核单次切片 0.5~14ms），
    // 单靠它会把普通正则判成 ReDoS（实测 [A-Za-z0-9_]{1,30}= 在 20 字符档读到 0.55~1.05ms）。
    // 因此追加**与机器速度无关**的第二条证据：阶梯是否逐档稳定增长。
    // 第三条证据（ISSUE #177 续，取代「等值复现」）：越阈必须是**非调度性**的。
    // 满载下越阈读数绝大多数是进程被切片 —— 一次停顿就能贡献 0.5~14ms，
    // 而单次 re.test 只有微秒级，读数与停顿同数量级时无法区分。
    // 这里现场量一次调度停顿的量级（自旋对照），读数不超过它就不定罪。
    const steady = steadyGrowth(rawHistory, thresholds.monotone.minFactor, thresholds.growthFloorMs);
    // ISSUE #2129：本档 5 遍里 ≥4 遍越阈同样是「非调度性」的强证据 ——
    // 单次切片停顿只能污染 1 遍（见 medianOf 注释），4/5 遍越阈不可能是噪声。
    // 原实现只认「阶梯逐段稳定增长」，低档位噪声一旦破坏某一段就把已起量的强证据一起否决。
    const roundsStrong = med.slowRounds >= 4;
    if (curWorst >= thresholds.absMs && !schedulingLike(curWorst) && (steady || roundsStrong)) {
      parentPort.postMessage({ id, ok: false, reason: 'canary', message: '绝对闸：' + ladder[g].len + ' 字符上单次匹配 ' + curWorst.toFixed(2) + 'ms（阈值 ' + thresholds.absMs + 'ms，阶梯 ' + rawHistory.map((v) => v.toFixed(4)).join('→') + 'ms）', worstMs: curWorst, worstLen: ladder[g].len });
      return;
    }
    // 成长闸（ISSUE #177）：分子/分母都用**未钳制**的实测值；上一档低于 minMs 时跳过
    // （亚微秒档的比值没有物理意义），并要求极端读数复现 ≥2 遍。
    // ISSUE #142 续：相邻两档只要有一档站得住 minMs，比值就有物理意义。
    // 旧实现只看 prevRaw（上一档），于是「上一档亚微秒 + 本档起量」的真灾难态
    // 只能靠绝对闸兜底，而绝对闸在满载下会被调度停顿掩盖。
    // ISSUE #1046（R129）：成长闸加两道约束，修满载下普通正则被误判灾难级。
    //   1. **绝对量级前置**：本档代表值低于 growthFloorMs 时，比值没有物理意义
    //      （正常正则的实测阶梯见 ISSUE #1046）。真灾难态在 12 字符档就远超这道前置，不损检出力。
    //   2. **极端读数要 3/5 遍**而不是 2/5：代表值取的是中位数，2 遍毛刺不进中位数，
    //      却能把 slowRounds 顶到 2 —— 载重下一次切片停顿（0.5~14ms）就够，于是定罪。
    if (g > 0 && Math.max(prevRaw, worst) >= thresholds.minMs && med.slowRounds >= 3 && worst >= thresholds.growthFloorMs) {
      const growth = worst / Math.max(prevRaw, 1e-6);
      if (growth >= thresholds.growth && steadyGrowth(rawHistory, thresholds.growth, thresholds.growthFloorMs)) {
        parentPort.postMessage({ id, ok: false, reason: 'canary', message: '成长闸：输入 ' + ladder[g-1].len + ' → ' + ladder[g].len + ' 字符，单次匹配 ' + prevRaw.toFixed(3) + 'ms → ' + worst.toFixed(3) + 'ms（' + growth.toFixed(1) + '×，阈值 ' + thresholds.growth + '×）', worstMs: worst, worstLen: ladder[g].len });
        return;
      }
    }
    prevRaw = worst >= thresholds.minMs ? worst : 0;
  }
  parentPort.postMessage({ id, ok: true, stage: 'canary' });

  // 第二段：全量匹配（lines 为 null/undefined 表示本轮只做金丝雀）
  // 注意：即便只做金丝雀，也必须回 stage:'done' —— 否则主线程收不到完成信号，
  // 会一直等到全量阶段的超时才 resolve（表现为「正常正则也要 3s」）。
  if (!lines) { parentPort.postMessage({ id, ok: true, stage: 'done', matched: [] }); return; }
  const out = [];
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < lines.length; i++) {
    if (re.test(lines[i])) out.push(i);
    // v0.58.3（monkey R3）：单行内灾难性回溯依然无法被中断，但跨行的预算失控可以。
    // 每 64 行看一次表，超预算即带 reason 返回，由调用方转成「结果不完整」的明确告知。
    if ((i & 63) === 63 && Number(process.hrtime.bigint() - t0) / 1e6 > budgetMs) {
      parentPort.postMessage({ id, ok: false, reason: 'budget', message: '匹配超出时间预算（已收集部分结果）', matched: out });
      return;
    }
  }
  parentPort.postMessage({ id, ok: true, stage: 'done', matched: out });
});
`

/**
 * 金丝雀毒输入（v0.58.3 起分两档，供比值法对照）：
 * 失败驱动（尾部不匹配）+ 纯重复（供 +/* 展开）+ 异质重复。
 * 小档同时充当「预热」，把 JIT/正则编译的一次性成本从大档的耗时里摘出去。
 */
function canaryInputs(len) {
  const half = Math.max(1, Math.round(len / 2))
  // 毒输入必须覆盖**不止一个原子**：把全部样本都写成 `a`，等于在测「`(a|aa)+` 这一个字面量」，
  // 而不是「交替歧义这个结构」。换个字母 `(x|xx)+$` 就完全测不出来（实测 a 版 0.6ms、x 版 0.0002ms）。
  // 交替歧义的回溯量取决于「两个分支共享前缀」——凡是同字重复的原子都成立，故按原子轮换。
  return ALPHABET.map((ch) => {
    const r = ch.repeat(len)
    const other = ALPHABET[(ALPHABET.indexOf(ch) + 1) % ALPHABET.length]
    return [
      r, r + '!', r + other, other.repeat(len), r + r,
      r + ch + other, (ch + other).repeat(half), r + other + r, (ch + other + ch + other).repeat(Math.max(1, Math.round(len / 4))) + '!'
    ]
  }).flat()
}

/**
 * 金丝雀阶梯：长度逐档加长，毒输入**累加**（新档只测新增样本，历史最坏值带上）。
 * 前两档刻意取得很短（10/12 字符）—— 灾难正则在这个规模只花几毫秒，
 * 足以量出成长率，又不至于让「从没被拒过」的正则在这里先卡死。
 */
export function canaryLadder(lens = GREP_CANARY_LADDER) {
  // 注意：每档只放**本档新样本**。曾误做成累加，结果 10 字符档测到的 0.036ms 成了后面几档
  // 共同的最坏值，成长闸永远读到 1.0× —— 灾难正则在 14 字符已经爆到 2ms 仍被判「正常」。
  return lens.map((len) => ({ len, samples: canaryInputs(len) }))
}

/** 金丝雀阈值（主线程配置，worker 执行；抽成常量便于单测固定语义） */
export const CANARY_THRESHOLDS = {
  absMs: GREP_CANARY_ABS_MS,
  growth: GREP_CANARY_GROWTH,
  monotone: GREP_CANARY_MONOTONE,
  tickMs: GREP_CANARY_TICK_MS,
  minMs: GREP_CANARY_MIN_MS,
  /**
   * ISSUE #88：计时噪声下限（ms）。相邻两档的「最坏耗时」都落在噪声区内时，
   * 成长比是噪声比值（实测同一个 `foo` 相邻档 0.0006 / 0.0031 能算出 5.2×），
   * 唯一后果就是误伤普通正则。取 0.002ms —— 真灾难态在 12 字符档就已经 ≥0.05ms
   * （实测 (a|aa)+$ 16 字符 0.13ms、20 字符 40ms），不受这个下限影响。
   */
  noiseFloorMs: GREP_CANARY_NOISE_FLOOR_MS,
  growthFloorMs: GREP_CANARY_GROWTH_FLOOR_MS
}

/** 常驻匹配 worker（懒建；被 terminate 后置空，下次调用重建）。 */
let _matchWorker = null
let _matchSeq = 0

function ensureWorker() {
  if (_matchWorker) return _matchWorker
  const w = new Worker(WORKER_SOURCE, { eval: true })
  // worker 自身崩溃（含被 terminate 之外的异常）→ 清空句柄，下次重建
  w.on('error', () => { if (_matchWorker === w) _matchWorker = null })
  w.on('exit', () => { if (_matchWorker === w) _matchWorker = null })
  w.unref?.() // 常驻但不阻止进程退出（CLI 单次运行结束即可退出）
  _matchWorker = w
  return w
}

/**
 * ISSUE #153：含超长行时的窗口匹配。
 * 每行为独立「行集」，长行按 GREP_MAX_LINE 切窗（重叠 256 字符防止命中被窗口边界切开），
 * 短行整条送。命中位置按窗口起偏还原成整行内偏移 —— 只用于判定「该行长窗口里有没有」。
 * 局限：跨窗口边界的**多字符**字面量仍可能漏（需同时落在窗口尾部与下一窗口头部之外）。
 */
const LONG_LINE_OVERLAP = 256

async function runMatchWindows(pattern, lines, timeoutFn, flags) {
  const longIdx = []
  for (let i = 0; i < lines.length; i++) if (lines[i].length > GREP_MAX_LINE) longIdx.push(i)
  if (!longIdx.length) return runMatch(pattern, lines, timeoutFn(), GREP_CANARY_TIMEOUT_MS, flags)

  // 短行一次性送（它们与老实现完全等价）
  const shortLines = lines.filter((_, i) => !longIdx.includes(i))
  const out = shortLines.length ? await runMatch(pattern, shortLines, timeoutFn(), GREP_CANARY_TIMEOUT_MS, flags) : null
  if (out && (out.ok === false || out.reason === 'budget' || out.reason === 'timeout')) return out
  const matched = new Set()
  // 短行命中要还原成原始行号
  if (out) {
    let k = 0
    for (let i = 0; i < lines.length; i++) {
      if (longIdx.includes(i)) continue
      if ((out.matched || []).includes(k)) matched.add(i)
      k++
    }
  }
  // 长行逐窗判定：先把长行替换成「窗口行」，再把命中反推回原行号
  const winLines = []
  const winOwner = []
  for (const i of longIdx) {
    const s = lines[i]
    for (let from = 0; from < s.length; from += GREP_MAX_LINE - LONG_LINE_OVERLAP) {
      winLines.push(s.slice(from, from + GREP_MAX_LINE + LONG_LINE_OVERLAP))
      winOwner.push(i)
    }
  }
  const m2 = await runMatch(pattern, winLines, timeoutFn(), GREP_CANARY_TIMEOUT_MS, flags)
  if (m2.ok === false) return m2
  for (const j of m2.matched || []) matched.add(winOwner[j])
  return { ok: true, matched: [...matched].sort((a, b) => a - b), truncatedLongLines: longIdx.length }
}

/**
 * 金丝雀阶段**硬超时**分支的可辨识文案。
 *
 * worker 内部判定的两条闸（「绝对闸」/「成长闸」）message 都带闸名，只有这条主线程兜底分支
 * 此前不带 —— 于是 `canaryVerdict().message` 落在本分支时，既无从分辨「哪道闸判的」，
 * `cli/cli.monkey7.redos.test.mjs` 里 R7-T2 那条 `expect(message).toMatch(/闸/)` 断言也形同虚设
 * （它只覆盖了 worker 内判定）。这里补上闸名，与 worker 内两条闸同口径。
 *
 * @param {number} canaryTimeoutMs 金丝雀阶段硬超时
 */
export function canaryTimeoutMessage(canaryTimeoutMs) {
  return `硬超时闸：该正则在 ${GREP_CANARY_LADDER[0]}~${GREP_CANARY_LADDER[GREP_CANARY_LADDER.length - 1]} 字符输入上的金丝雀预检超过 ${canaryTimeoutMs}ms 未返回（指数级回溯）`
}

/**
 * 执行一次受控匹配（金丝雀 + 全量，同一 worker 一次往返序列）。
 * @param {string} pattern 正则源
 * @param {string[]|null} lines 行集；null 表示只跑金丝雀
 * @param {number} timeoutMs 全量阶段硬超时（到点 terminate）
 * @param {number} canaryTimeoutMs 金丝雀阶段硬超时
 * @param {string} flags 正则标志（如 'i'）。worker 与主线程必须用**同一份**正则语义，
 *   否则主线程 `new RegExp(p,'i')` 只是编译了个用不到的对象，实际匹配仍在 worker 里按无标志跑 ——
 *   表现为 ignoreCase 静默失效。
 * @returns {Promise<{ok:true,matched:number[]}|{ok:false,reason:'canary'|'timeout'|'error',message:string}>}
 */
function runMatch(pattern, lines, timeoutMs, canaryTimeoutMs, flags = '') {
  return new Promise((resolve) => {
    const worker = ensureWorker()
    if (!worker) {
      resolve({ ok: false, reason: 'error', message: 'worker 启动失败' })
      return
    }
    const id = ++_matchSeq
    let settled = false
    let stage = 'canary'
    const ladder = canaryLadder()
    // v0.58.3（monkey R3）：金丝雀阶段的硬超时取「预算」与「静音上限」的较小值。
    // 预算 5s 时，一个漏网的正则会先安静地卡 5s 才被 terminate —— 对 CLI 来说就是
    // 「明明该秒拒，却等了 5 秒」。压到 750ms：金丝雀的毒输入最长 16 字符，
    // 正常正则连 0.1ms 都用不到，750ms 内没出结果只可能是回溯爆了。
    const canaryDeadline = Math.min(canaryTimeoutMs, GREP_CANARY_TIMEOUT_MS)

    const cleanup = () => {
      clearTimeout(timer)
      worker.off('message', onMsg)
      worker.off('error', onErr)
      worker.off('exit', onExit)
    }
    const finish = (r, hard) => {
      if (settled) return
      settled = true
      cleanup()
      // v0.58.3（monkey R3）：此前只有 canary 超时才销毁 worker，全量阶段超时（reason:'timeout'）
      // 走的是 hard=false —— 一个卡在灾难性回溯里的线程被留在池里，后续每次调用都可能撞上它。
      // 现在的规则更简单：**任何非正常结束都销毁**，下次调用自动重建（自愈）。
      if (hard) {
        try { worker.terminate() } catch { /* ignore */ }
        if (_matchWorker === worker) _matchWorker = null
      }
      resolve(r)
    }
    const timeoutResult = () =>
      stage === 'canary'
        ? { ok: false, reason: 'canary', message: canaryTimeoutMessage(canaryTimeoutMs) }
        : { ok: false, reason: 'timeout', message: `正则匹配超过 ${timeoutMs}ms 未返回，已终止（疑似灾难性回溯 ReDoS）` }

    let timer = setTimeout(() => finish(timeoutResult(), true), canaryDeadline)

    const onMsg = (m) => {
      if (!m || m.id !== id) return // 丢弃过期/串线消息
      // v0.58.3（monkey R3 自查发现的顺序陷阱）：worker 的金丝雀一旦判定为灾难级，
      // 回的是 { ok:false, reason:'canary' }，**不带 stage**。若先判 stage 再判 ok，
      // 这条判定会被当成「全量阶段完成」，静默变成「没有匹配」—— 灾难正则反而放行。
      // 所以：ok===false 必须先于 stage 分支处理。
      if (m.ok === false && m.reason === 'canary') {
        finish({ ok: false, reason: 'canary', message: String(m.message || '金丝雀预检判定为灾难级正则') }, true)
        return
      }
      if (m.stage === 'canary') {
        stage = 'full'
        clearTimeout(timer)
        timer = setTimeout(() => finish(timeoutResult(), true), timeoutMs)
        return
      }
      if (m.ok !== true) {
        // 预算内提前收工不算灾难（正则本身不慢，只是文件太大）→ 正常保活，把部分结果带回去
        finish({ ok: false, reason: m.reason || 'error', message: String(m.message || '匹配失败'), matched: m.matched || [] }, false)
        return
      }
      // v0.58.3+（ISSUE #62）：worker 的**每一条**完成消息都带着 matched。
      // 老实现只在 ok:true 时读它 —— 于是下面两种正常路径的结果被整批丢掉：
      //   ① `budget`（跨过 64 行检查点且超预算）：matched 明明已经算好；
      //   ② 只跑金丝雀（lines=null）：本来就没有 matched，静默成空数组。
      // 结果是**高命中率文件必然假阴性**：命中的行数一旦超过 64 行，
      // 该文件就一行也报不出来，调用方只看到「没有匹配」。现在统一按「有就带上」处理。
      finish({ ok: true, matched: m.matched || [] }, false)
    }
    const onErr = (e) => finish({ ok: false, reason: 'error', message: `worker 异常：${e?.message || e}` }, true)
    const onExit = () => finish({ ok: false, reason: 'error', message: 'worker 意外退出' }, true)

    worker.on('message', onMsg)
    worker.on('error', onErr)
    worker.on('exit', onExit)
    // v0.58.3（monkey R3）：并发调用共用同一个常驻 worker，listener 会累加 ——
    // 6 路并发就触发 MaxListenersExceededWarning（11 个 error/exit/message listener）。
    // 提高上限而非改成单飞：grep 是只读操作，并发本来就是合法的。
    if (worker.getMaxListeners() !== 0) worker.setMaxListeners(0)

    try {
      worker.postMessage({ id, pattern, lines, poison: ladder, budgetMs: timeoutMs, thresholds: CANARY_THRESHOLDS, flags: flags || '' })
    } catch (e) {
      finish({ ok: false, reason: 'error', message: `worker 投递失败：${e?.message || e}` }, true)
    }
  })
}

/** 供进程收尾时显式关闭常驻 worker（避免测试进程残留句柄）。 */
export function closeGrepWorker() {
  const w = _matchWorker
  _matchWorker = null
  if (w) { try { w.terminate() } catch { /* ignore */ } }
}

/**
 * 静态预检：拒绝「嵌套量词」族（(a+)+ / (a*)* / (a{1,}){2,}）。
 * 最典型的一类灾难性回溯，静态判定代价极低且几乎无误伤。
 */
export function looksNestedQuantifier(pattern) {
  return /\((?:[^()\\]|\\.)*[+*]\)\s*[+*{]|\((?:[^()\\]|\\.)*\{\d+,?\d*\}\)\s*[+*{]/.test(pattern)
}

/**
 * 金丝雀预检（对外暴露，便于单测）：32 字符毒输入上超预算 → 判灾难级。
 * 标定依据（worker 实测，含 ~25ms 线程启动开销）：
 *   正常正则（\bfoo\b / [a-z]+\d / (?:foo|bar|baz)+qux / 邮箱 …）在 len=24~48 全段**恒定 ~25ms**，与输入长度无关；
 *   灾难正则 (a|aa)+$ → 24:52ms 28:161ms 32:980ms 40:超时；(a+)+b → 24:1193ms 28:超时。
 * 取 200ms 预算：正常形态有 8 倍余量（零误伤），灾难形态在 len=32 时必然触线。
 */
export async function canaryRejected(pattern) {
  const r = await runMatch(pattern, null, GREP_MATCH_TIMEOUT_MS, GREP_CANARY_TIMEOUT_MS)
  // ISSUE #2129：**判定不可用**（worker 启动失败 / 异常 / 非金丝雀失败）不得被当成「没拦住」。
  // 旧实现只认 reason === 'canary'，其余失败一律 return false —— 调用方据此放行，
  // 等于把「判不了」静默当成「安全」。这里改为显式抛错，让调用方失败而不是放行。
  if (r.ok === false && r.reason !== 'canary') {
    throw new Error(`金丝雀预检判定不可用（${r.reason}）：${r.message || '未知原因'}`)
  }
  return r.ok === false && r.reason === 'canary'
}

/**
 * 金丝雀预检的结构化结论（ISSUE #1929）：rejected 之外带上闸名与实测阶梯，
 * 让误判可诊断 —— 此前布尔返回值把「哪道闸、各档耗时多少」全部丢掉，
 * 云端偶发误伤时无从对症。canaryRejected 保留为它的薄封装（既有调用方零改动）。
 */
export async function canaryVerdict(pattern) {
  const r = await runMatch(pattern, null, GREP_MATCH_TIMEOUT_MS, GREP_CANARY_TIMEOUT_MS)
  const rejected = r.ok === false && r.reason === 'canary'
  return { rejected, reason: rejected ? 'canary' : r.ok === false ? r.reason : 'ok', message: String(r.message || '') }
}

/**
 * 写类目标的前置判定（ISSUE #214）：目标是目录时给结构化拒绝。
 * 读侧 `file_read` 一直有 `不是普通文件`，写/改侧从来没有 —— 同一类输入三种回执，
 * 其中两种是 `EISDIR: ... rename '/tmp/.../.foo.tmp-1234-abcd' -> ...` 这种原始 fs 文案，
 * 既漏临时文件名与宿主路径，也让模型无法区分「路径写错了」和「目标是个目录」。
 * @returns {string} 非空即为错误回执
 */
function targetKind(abs, cwd, rawPath) {
  let st
  try { st = fs.statSync(abs) } catch { return '' } // 不存在 = 新建，交给下游
  if (st.isDirectory()) {
    return `ERROR: 目标是目录而不是文件：${rawPath}（写/改需要指到具体文件名，例如 ${String(rawPath).replace(/\/+$/, '')}/<name>）。`
  }
  return ''
}

/**
 * ISSUE #237：把 fs 原始错误收敛成结构化回执。
 * 原始 message 里带着临时文件名（`.foo.tmp-<pid>-<rand>`）与宿主绝对路径 ——
 * 既是噪声，也让模型据此去读/写一个并不存在的临时文件。
 * @param {any} e 原始异常
 * @param {string} name 用户可见的文件名（不是绝对路径）
 */
function toolError(e, name) {
  const code = String(e?.code || '')
  if (code === 'ENAMETOOLONG') return new Error(`文件名或路径过长（ENAMETOOLONG）：${name}`)
  if (code === 'ENOSPC') return new Error(`磁盘空间不足（ENOSPC）：${name}`)
  if (code === 'EACCES' || code === 'EPERM') return new Error(`没有写权限（${code}）：${name}`)
  if (code === 'EROFS') return new Error(`文件系统只读（EROFS）：${name}`)
  return new Error(`${code || '写入失败'}：${name}`)
}

/** 原子写：同目录临时文件 + rename（同分区 rename 原子），进程被杀不留半截文件 */
export function atomicWrite(absPath, content, encoding = 'utf8') {
  const dir = path.dirname(absPath)
  const tmp = path.join(dir, `.${path.basename(absPath)}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`)
  // ISSUE #214：writeFileSync 失败（EISDIR / ENOSPC / EACCES）同样要清临时文件 ——
  // 旧实现只包了 rename，写那一步抛错时临时文件留在原地。
  try {
    fs.writeFileSync(tmp, content, encoding)
    fs.renameSync(tmp, absPath)
  } catch (e) {
    try { fs.unlinkSync(tmp) } catch { /* ignore */ }
    // ISSUE #237：ENAMETOOLONG 等错误原样透出，把临时文件名与宿主绝对路径一起抛给模型
    // （`open '/tmp/xxx/.<原名>.tmp-1234-abcd'`）。上游 #214 刚把 EISDIR 收成结构化回执，
    // 这里同口径：错误码保留，路径与临时名不回传。
    throw toolError(e, path.basename(absPath))
  }
}

// ============================================================================
// PLE relay 远程模式（TASK_RELAY_URL 存在时启用）
// ----------------------------------------------------------------------------
// 所有文件/命令工具改走 taskbridge.Relay，作用于任务容器（TASK_WORKDIR）。
// 设计原则（最贴近 pi-opus 范例、最少侵入内核）：
//  - 本地模式代码路径一字未动；远程分支独立成函数，复用同一套判定/限额/归一助手；
//  - 危险门自动放行：任务容器是赛事隔离沙箱，要求全自主（本地模式危险门不变）；
//  - 输出钳制（MAX_TOOL_OUT 50KB）与超时钳制（600s / 任务总时限）保留；
//  - grep/glob 的「目录遍历」用 relay exec 跑 find 等价命令，文件内容经 relay
//    read_file 取回后仍走本地同一套 worker 匹配管线 —— JS 正则语义与 ReDoS
//    护栏（嵌套量词静态闸 + 金丝雀 + worker 硬超时）完整保留；
//  - file_edit 的精确替换逻辑（applyEdit + 命中区段回填 + 字节无损影子）原样复用。
// ============================================================================

// ============================================================================
// D9 视觉通道：file_read 命中图像 → 登记「待附图像」队列 → agent 下一轮以 OpenAI
// 多模态 content 数组（image_url data URI）附给模型。本地/relay 两模式同生效。
// 队列挂在 ctx.visionQueue（runAgent 注入）；CODER176_VISION=0/false/off 可关回纯文本。
// ============================================================================
const VISION_MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' }
const VISION_SINGLE_MAX = 8 * 1024 * 1024  // 单图 8MB
const VISION_TOTAL_MAX = 16 * 1024 * 1024  // 单请求图像总量 16MB
function visionEnabled() {
  const v = String(process.env.CODER176_VISION ?? '1').trim().toLowerCase()
  return v !== '0' && v !== 'false' && v !== 'off'
}
function imageMimeOf(p) {
  const ext = path.posix.extname(String(p || '').toLowerCase())
  return VISION_MIME[ext] || null
}
function mbLabel(n) { return (n / 1024 / 1024).toFixed(1) + 'MB' }
/**
 * D9：file_read 命中图像且视觉开启时读字节登记到 ctx.visionQueue，返回简短文本占位；
 * 非图像 / 视觉关闭 / 无队列 → 返回 null（调用方回落原文本逻辑，文本文件行为零变化）。
 * readBytes 由调用方按模式提供（relay read_file 或本地 fs）。单图 8MB、本轮总量 16MB 上限，
 * 超限回执提示缩小；模型已拒图（ctx.visionRejected）则回占位注记不再登记。
 */
async function tryVisionImage(absPath, displayPath, ctx, readBytes) {
  if (!visionEnabled()) return null
  const mime = imageMimeOf(absPath)
  if (!mime) return null
  if (ctx?.visionRejected) return `[image omitted: model rejected image input; ${displayPath}]`
  const queue = ctx?.visionQueue
  if (!Array.isArray(queue)) return null // 无队列（直接调 executeTool 的测试等）→ 回落文本
  let buf
  try { buf = await readBytes() } catch (e) { return `ERROR: 读取图像失败：${displayPath}（${e?.message || e}）` }
  if (buf.length > VISION_SINGLE_MAX) return `ERROR: 图像 ${displayPath} 为 ${mbLabel(buf.length)}，超过单图 8MB 上限；请缩小后再读。`
  const total = queue.reduce((n, i) => n + i.bytes, 0)
  if (total + buf.length > VISION_TOTAL_MAX) return `ERROR: 本轮待附图像总量将超 16MB 上限（已 ${mbLabel(total)}）；请减少或缩小图像后再读。`
  queue.push({ path: displayPath, base64: buf.toString('base64'), mime, bytes: buf.length })
  return `[image attached to next model call: ${displayPath}, ${mbLabel(buf.length)}]`
}

/** 远程模式结果里的路径展示：相对 TASK_WORKDIR，越出则给绝对路径（与本地 relative(cwd) 同口径） */
function relLabel(p) {
  const rel = path.posix.relative(TASK_WORKDIR, p)
  return rel && !rel.startsWith('..') ? rel : p
}

/** 远程工具分发入口（executeTool 在 relayEnabled() 时转入） */
async function executeToolRemote(name, args, ctx) {
  try {
    switch (name) {
      case 'file_read': return await remoteFileRead(args, ctx)
      case 'file_write': return await remoteFileWrite(args, ctx)
      case 'file_edit': return await remoteFileEdit(args, ctx)
      case 'grep': return await remoteGrep(args, ctx)
      case 'glob': return await remoteGlob(args, ctx)
      case 'run_command': return await remoteRunCommand(args, ctx)
      default: return `ERROR: unknown tool ${name}`
    }
  } catch (e) {
    return `ERROR: ${e?.message || String(e)}`
  }
}

/** file_read：relay read_file（base64 解码）+ 与本地相同的 200KB 钳制 / offset / limit 行级逻辑 */
async function remoteFileRead(args, ctx) {
  const p = taskPath(args?.path)
  // D9：图像 → 视觉队列（占位回执），不再把 base64 当文本塞进历史
  const img = await tryVisionImage(p, args?.path, ctx, async () => {
    const rr = await relayCall('read_file', { path: p })
    if (rr.ok === false) throw new Error(rr.error || '文件不存在或读取失败')
    if (rr.truncated) throw new Error('文件超过 10MB')
    return Buffer.from(rr.content_b64 || '', 'base64')
  })
  if (img !== null) return img
  const r = await relayCall('read_file', { path: p })
  if (r.ok === false) return `ERROR: 文件不存在或读取失败：${args?.path}（${r.error || '未知原因'}）`
  if (r.truncated) {
    return `ERROR: 文件 ${args?.path} 为 ${r.size} 字节，超过单次读取 10MB 上限；请用 run_command 分段读取（如 sed -n '1,200p' <文件>）。`
  }
  let buf = Buffer.from(r.content_b64 || '', 'base64')
  let byteTruncated = false
  if (buf.length > MAX_READ_BYTES) { buf = buf.subarray(0, MAX_READ_BYTES); byteTruncated = true }
  const text = buf.toString('utf8')
  const lines = normalizeLines(text)
  // offset / limit 校验与本地 file_read 逐字同口径（ISSUE #163 / #186）
  const rawOffset = args?.offset
  const offsetNum = Number(rawOffset)
  let badOffset = ''
  if (rawOffset !== undefined && rawOffset !== null && rawOffset !== '') {
    if (!Number.isFinite(offsetNum)) badOffset = `offset 非数字：${String(rawOffset)}`
    else if (offsetNum < 1) badOffset = `offset 必须 ≥1（拿到 ${offsetNum}）`
  }
  if (badOffset) return `ERROR: ${badOffset}。行号从 1 开始。`
  const offset = rawOffset === undefined || rawOffset === null || rawOffset === '' ? 1 : Math.round(offsetNum)
  const limitRes = sanitizeInt(args?.limit, { name: 'limit', fallback: 0, max: Number.MAX_SAFE_INTEGER })
  if (limitRes.error) return limitRes.error
  const limit = limitRes.value
  if (offset > lines.length) {
    return `ERROR: offset=${offset} 越过文件末尾（${args?.path} 共 ${lines.length} 行）。行号从 1 开始。`
  }
  const slice = limit > 0 ? lines.slice(offset - 1, offset - 1 + limit) : lines.slice(offset - 1)
  const body = slice.join('\n')
  const notes = []
  if (byteTruncated) notes.push(`文件超过单次读取上限 ${Math.round(MAX_READ_BYTES / 1024)}KB，已截断（可用 offset 续读）`)
  return clampOutput(notes.length ? `（${notes.join('；')}）\n${body}` : body)
}

/** file_write：relay write_file（base64）。Relay 侧自动按 4MB 分块转发，>10MB 内容仍按本地上限拒绝 */
async function remoteFileWrite(args, ctx) {
  const p = taskPath(args?.path)
  const content = args?.content
  if (typeof content !== 'string') {
    return `ERROR: content 必须是字符串（拿到 ${content === null ? 'null' : Array.isArray(content) ? '数组' : typeof content}）。写空文件请显式传 content: ""。`
  }
  if (Buffer.byteLength(content, 'utf8') > MAX_WRITE_BYTES) {
    return `ERROR: 内容超过单文件写入上限（${Math.round(MAX_WRITE_BYTES / 1024 / 1024)}MB）。${WRITE_LIMIT_HINT}`
  }
  const r = await relayCall('write_file', { path: p, content_b64: Buffer.from(content, 'utf8').toString('base64') })
  if (r.ok === false) return `ERROR: 写入失败：${args?.path}（${r.error || '未知原因'}）`
  ctx.onFileWritten?.(p)
  return `已写入 ${relLabel(p)}（${Buffer.byteLength(content, 'utf8')} 字节）。`
}

/** file_edit：relay 读原文 → 本地同一套精确替换（applyEdit + 区段回填 + 字节无损）→ relay 写回 */
async function remoteFileEdit(args, ctx) {
  const p = taskPath(args?.path)
  const oldStr = String(args?.old_string ?? '')
  const newStr = String(args?.new_string ?? '')
  if (!oldStr) return 'ERROR: old_string 不能为空。'
  const r = await relayCall('read_file', { path: p })
  if (r.ok === false) return `ERROR: 文件不存在或读取失败：${args?.path}（${r.error || '未知原因'}）`
  if (r.truncated) {
    return `ERROR: 文件 ${args?.path} 超过 10MB，file_edit 无法一次读全；请用 run_command（如 python/sed）修改。`
  }
  const diskBuf = Buffer.from(r.content_b64 || '', 'base64')
  // ISSUE #327：字节无损 —— 非法 UTF-8 用 latin1 影子（每字节 1 字符、可逆）
  const lossy = isLossyUtf8(diskBuf)
  const diskText = lossy ? diskBuf.toString('latin1') : diskBuf.toString('utf8')
  const crlfFile = diskBuf.toString('latin1').includes('\r\n')
  const text = normalizeLines(diskText).join('\n')
  const replaceAll = sanitizeBool(args?.replace_all, 'replace_all', false)
  if (replaceAll.error) return replaceAll.error
  const toShadow = lossy ? (v) => Buffer.from(v, 'utf8').toString('latin1') : (v) => v
  const oldT = toShadow(oldStr)
  const edit = applyEdit(text, oldT, toShadow(newStr), replaceAll.value)
  if (!edit.ok) {
    if (edit.reason === 'not-found') return 'ERROR: old_string 在文件中未找到（请先 file_read 精确复制原文）。'
    if (edit.reason === 'ambiguous') return `ERROR: old_string 出现 ${edit.count} 次（需 replace_all=true 或提供更长的唯一片段）。`
    return `ERROR: ${edit.message}`
  }
  const count = edit.count
  if (edit.text === text) {
    return `未改动 ${relLabel(p)}（old_string 与 new_string 相同，文件内容无变化）。`
  }
  // ISSUE #238 / #243：只替换命中区段，未命中的字节与换行风格原样保留
  const next = replaceInDiskText(diskText, text, oldT, toShadow(newStr), replaceAll.value, crlfFile)
  const w = await relayCall('write_file', { path: p, content_b64: Buffer.from(next, lossy ? 'latin1' : 'utf8').toString('base64') })
  if (w.ok === false) return `ERROR: 编辑写回失败：${args?.path}（${w.error || '未知原因'}）`
  ctx.onFileWritten?.(p)
  const note = lossy ? '文件不是合法 UTF-8，只替换了命中字节，其余字节原样保留。' : ''
  return `已修改 ${relLabel(p)}（${count} 处替换）。${note}`
}

/** run_command：relay exec。命令前拼 cd '<TASK_WORKDIR>'；危险门自动放行（隔离沙箱）；超时/输出钳制保留 */
async function remoteRunCommand(args, ctx) {
  const command = String(args?.command || '').trim()
  if (!command) return 'ERROR: 缺少 command。'
  // 远程模式刻意不过 isDangerous / ensureWritePermission：任务容器是赛事隔离沙箱，
  // 全自主要求下危险门自动放行（本地模式的危险门 + 权限门逐字不变）。
  const rawTimeout = args?.timeout_ms ?? args?.timeout
  const toRes = sanitizeTimeout(rawTimeout)
  if (toRes.error) return toRes.error
  const requested = toRes.value
  let timeoutMs = requested
  let clampedByDeadline = false
  if (Number.isFinite(Number(ctx?.deadlineMs))) {
    const remaining = Number(ctx.deadlineMs) - Date.now()
    if (remaining <= 0) return 'ERROR: 任务总时限（--timeout）已到，不再执行新命令。'
    const cap = Math.max(1, Math.round(remaining))
    timeoutMs = Math.min(requested, cap)
    clampedByDeadline = timeoutMs < requested || remaining < 1000
  }
  // 协议 exec_timeout_sec 上限 600s；毫秒向上取整成秒，至少 1s
  const timeoutSec = Math.max(1, Math.min(600, Math.ceil(timeoutMs / 1000)))
  const wrapped = `cd ${shQuote(TASK_WORKDIR)} || exit 1\n${command}`
  const r = await relayCall('exec', { command: wrapped, timeout_sec: timeoutSec }, (timeoutSec + 30) * 1000)
  if (r.ok === false) return `ERROR: 命令执行失败：${r.error || '未知原因'}`
  let output = String(r.output ?? '')
  if (r.truncated) output += '\n[输出超过 100KB，中段已被截断；请把输出写入文件再分段读取]'
  const why = r.timed_out
    ? clampedByDeadline
      ? `（受任务总时限钳制，已被中止；上限 ${timeoutSec}s）`
      : `（命令超时被中止，上限 ${timeoutSec}s）`
    : ''
  const head = `exit=${r.exit_code ?? 'null'}${why}`
  return clampOutput(`${head}\n--- output (stdout+stderr) ---\n${output || '(空)'}`)
}

/** 远程目录遍历的默认跳过目录（与本地 glob/grep 的 skipDirs 同一份名单） */
const REMOTE_SKIP_DIRS = ['node_modules', '.git', 'dist', 'out', '.next', 'build', 'coverage', '.cache']

/**
 * 用 relay exec 在任务容器里列文件（find 等价命令）。
 * 返回 { missing?, single?, files: [{rel, size}], timedOut, truncated, depthTruncated }：
 *  - root 是文件 → single:true；不存在 → missing:true；
 *  - files 的 rel 相对 root（posix 分隔符），size 为字节数（-1 = 未知）；
 *  - 优先 GNU find -printf '%s\t%p\n' 拿大小（便于跳过 >2MB 文件不传输）；
 *    不支持时（busybox 等）回落 -print。
 *  - L2：剪枝只作用于目录（-type d），同名普通文件不被误剪（与本地 skipDirs 仅目录同口径）；
 *    深度上限截断以「恰在 WALK_MAX_DEPTH 层的目录数」计数（depthTruncated）。注意与本地口径**不同**：
 *    本地 depthTruncated 数的是第 33 层被拒进入的目录数，此处数第 32 层目录（其子层被截），
 *    一目录多子目录时两者量不同；注记文案按远端口径如实描述（「达到深度上限」），不声称与本地等量。
 *  - M1：truncated（listing 输出超 100KB 被评测器截断）必须随回执告知调用方，不得静默。
 */
async function remoteListTree(root, includeHidden) {
  const prune = REMOTE_SKIP_DIRS.map((n) => `-name ${shQuote(n)}`).join(' -o ')
  const skipPrune = `-type d \\( ${prune} \\) -prune -o`
  const hiddenPrune = includeHidden ? '' : " -type d -name '.*' -prune -o"
  const findFiles = `find . -mindepth 1 -maxdepth ${WALK_MAX_DEPTH} ${skipPrune}${hiddenPrune} -type f`
  // 深度上限截断计数：统计恰在 WALK_MAX_DEPTH 层的目录（其更深层内容未被列出）
  const findDepth = `find . -mindepth ${WALK_MAX_DEPTH} -maxdepth ${WALK_MAX_DEPTH} ${skipPrune}${hiddenPrune} -type d -printf '.'`
  const mkScript = (findTail) =>
    `if [ -f ${shQuote(root)} ]; then printf '__SINGLE_FILE__\\n'; ` +
    // D2：findFiles 后立刻 rc=$?，结尾 exit $rc —— 保留主 listing 的退出码，
    // 不让收尾的深度统计（恒 0）掩盖 find 失败（busybox 不支持 -printf 时回落需要它）。
    // D2-R 三保险：① 深度计数用 `printf '__DEPTH__%s\n' "$(…|wc -c)"` 显式前缀+换行，
    // 计数附着在标记行上，不再裸数字/无换行拼接；③ 仅 rc==0 才运行 findDepth 计深度，
    // rc!=0 时发射占位标记 `__DEPTH__0`（不跑 findDepth，避免其 stderr 与计数交错成幻影裸行）。
    `elif [ -d ${shQuote(root)} ]; then cd ${shQuote(root)} || exit 1; ${findFiles} ${findTail}; rc=$?; if [ "$rc" -eq 0 ]; then printf '__DEPTH__%s\\n' "$(${findDepth} | wc -c)"; else printf '__DEPTH__0\\n'; fi; exit $rc; ` +
    `else printf '__MISSING__\\n'; fi`
  let r = await relayCall('exec', { command: mkScript("-printf '%s\\t%p\\n'"), timeout_sec: 60 })
  if (r.ok === false) throw new Error(`目录 listing 失败：${r.error || '未知原因'}`)
  let out = String(r.output || '')
  if (out.startsWith('__MISSING__')) return { missing: true, files: [], timedOut: false, truncated: false, depthTruncated: 0 }
  if (out.startsWith('__SINGLE_FILE__')) return { single: true, files: [], timedOut: false, truncated: false, depthTruncated: 0 }
  let files = parseFindList(out)
  // D2：回落判据双保险 —— find 失败（exit 非 0）**或**输出含 find 错误噪声（busybox 等不支持
  // -printf；个别实现退出码可能被掩盖）。仅当一个文件都没列出时才回落 -print，避免误伤空目录。
  const findErrorNoise = /find:[^\n]*(?:unrecognized|unknown|invalid|illegal|unsupported|not supported|bad (?:option|operand))/i.test(out)
  if (files.length === 0 && (r.exit_code !== 0 || findErrorNoise)) {
    // -printf 不被支持（或 find 缺失）：回落 -print（无大小信息）
    r = await relayCall('exec', { command: mkScript('-print'), timeout_sec: 60 })
    if (r.ok === false) throw new Error(`目录 listing 失败：${r.error || '未知原因'}`)
    out = String(r.output || '')
    if (out.startsWith('__MISSING__')) return { missing: true, files: [], timedOut: false, truncated: false, depthTruncated: 0 }
    if (out.startsWith('__SINGLE_FILE__')) return { single: true, files: [], timedOut: false, truncated: false, depthTruncated: 0 }
    files = parseFindList(out)
  }
  return { files, timedOut: !!r.timed_out, truncated: !!r.truncated, depthTruncated: parseDepthCount(out) }
}

/** 从 listing 输出里取深度截断计数（__DEPTH__<n> 标记行；该行在输出末尾，截断保留尾部时仍在） */
function parseDepthCount(out) {
  const m = String(out).match(/^__DEPTH__\s*(\d+)/m)
  return m ? Number(m[1]) : 0
}

/** M1：listing 截断/超时/深度注记（grep/glob 共用，随回执告知，不静默） */
function listingNotes(listing) {
  const notes = []
  if (listing.timedOut) notes.push('目录 listing 超时，候选文件可能不全')
  if (listing.truncated) notes.push('目录 listing 输出超 100KB 被截断，候选文件不全（中段丢失），请缩小 path 或分目录搜索')
  if (listing.depthTruncated) notes.push(`${listing.depthTruncated} 个目录达到深度上限 ${WALK_MAX_DEPTH} 层，更深层未进入（结果可能不全）`)
  return notes
}

/** 解析 find 输出：'size\tpath'（-printf）或 'path'（-print）；过滤 stderr 噪声行 */
function parseFindList(out) {
  const files = []
  for (const line of String(out).split('\n')) {
    // D2-R 保险②：跳过 find 噪声行、__DEPTH__/__DEPTH_COUNT__ 标记行，以及**裸数字行**
    // （busybox 下 wc 计数可能泄漏成独立裸行「0」，绝不能当作文件候选撑破回落闸）。
    // 合法文件恒带 './' 前缀（find 输出），裸数字只可能是泄漏的计数，故跳过安全。
    if (!line || line.startsWith('find:') || line.startsWith('__') || /^\d+$/.test(line)) continue
    const tab = line.indexOf('\t')
    let size = -1
    let p = line
    if (tab > 0 && /^\d+$/.test(line.slice(0, tab))) {
      size = Number(line.slice(0, tab))
      p = line.slice(tab + 1)
    }
    if (p.startsWith('./')) p = p.slice(2)
    if (!p || p === '.') continue
    files.push({ rel: p, size })
  }
  files.sort((a, b) => a.rel.localeCompare(b.rel))
  return files
}

/** glob：find 列文件 + 本地同一套 compileGlobMatcher 过滤（语义与本地一致） */
async function remoteGlob(args, ctx) {
  const rawPattern = String(args?.pattern || '')
  if (!rawPattern) return 'ERROR: 缺少 pattern。'
  // ISSUE #199 同口径：单段、无通配、与 TASK_WORKDIR 下某目录同名 → 按目录名理解
  let isDirName = false
  const trimmed = rawPattern.trim()
  if (trimmed && !/[/?*[\]{}]/.test(trimmed) && !trimmed.includes(',')) {
    try {
      const chk = await relayCall('exec', { command: `test -d ${shQuote(taskPath(trimmed))} && printf yes`, timeout_sec: 15 })
      isDirName = chk.ok !== false && String(chk.output || '').trim() === 'yes'
    } catch { isDirName = false }
  }
  const pattern = isDirName ? rawPattern : normalizeGlob(rawPattern)
  const re = isDirName ? compileGlobMatcher(rawPattern, { literal: true }) : compileGlobMatcher(rawPattern)
  if (!re) return `ERROR: glob 非法：${rawPattern}`
  if (re.onlyNegative) {
    return `ERROR: glob「${rawPattern}」只有排除分支（以 ! 开头），没有可命中的正向模式。请写成"*.ts,!vendor/**"或另给 pattern。`
  }
  const maxRes = sanitizeInt(args?.max_results ?? args?.maxResults, { name: 'max_results', fallback: 100, max: 500 })
  if (maxRes.error) return maxRes.error
  const max = maxRes.value
  const ghRes = sanitizeBool(args?.includeHidden, 'includeHidden', false)
  if (ghRes.error) return ghRes.error
  const includeHidden = ghRes.value
  const rawPath = args?.path ? String(args.path).replace(/\\/g, '/') : ''
  const root = rawPath ? taskPath(rawPath) : TASK_WORKDIR
  const listing = await remoteListTree(root, includeHidden)
  if (listing.missing) return `ERROR: 路径不存在：${rawPath || root}`
  const found = []
  if (listing.single) {
    const base = path.posix.basename(root)
    if (globHit(re, base, base)) found.push(relLabel(root))
  } else {
    for (const f of listing.files) {
      if (found.length >= max) break
      const base = path.posix.basename(f.rel)
      if (base.length > 200) continue
      if (globHit(re, f.rel, base)) found.push(relLabel(path.posix.join(root, f.rel)))
    }
  }
  const listNotes = listingNotes(listing)
  const dirNote = isDirName && !found.length
    ? `目录名命中但未列出（glob 只返回文件）：${rawPattern}`
    : ''
  if (!found.length) {
    const why = [
      dirNote ? `${dirNote}；要找目录请用 ls 或 ${rawPattern}/**` : '',
      includeHidden ? '' : '隐藏目录（以 . 开头）默认不搜，需要时加 includeHidden=true',
      ...listNotes
    ].filter(Boolean)
    return clampOutput(`没有匹配「${pattern}」的文件。${why.length ? `\n（${why.join('；')}）` : ''}`)
  }
  const globHead = `找到 ${found.length} 个文件${found.length >= max ? `（已达 max_results=${max} 上限）` : ''}`
  return clampWithMeta(`${globHead}\n${found.map(escapeCtlPath).join('\n')}`, listNotes)
}

/**
 * grep：find 列候选文件 → relay read_file 取内容（并发 6，评测允许 8 路并发请求）
 * → 本地同一套 worker 匹配管线（金丝雀 / 硬超时 / 长行切窗 / 预算）。
 * 参数校验、命中格式、归因文案与本地 grep 同口径。
 */
async function remoteGrep(args, ctx) {
  const rawPattern = String(args?.pattern || '')
  if (!rawPattern) return 'ERROR: 缺少 pattern。'
  const literalRes = sanitizeBool(args?.literal, 'literal', false)
  if (literalRes.error) return literalRes.error
  const literal = literalRes.value
  const pattern = literal ? rawPattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : rawPattern
  if (!literal && looksNestedQuantifier(pattern)) {
    return 'ERROR: 正则包含嵌套量词（形如 (a+)+ / (a*)*），存在灾难性回溯（ReDoS）风险，已拒绝。请改写为等价的无嵌套量词表达式（或用 literal=true 走纯文本搜索）。'
  }
  const icRes = sanitizeBool(args?.ignoreCase, 'ignoreCase', true)
  if (icRes.error) return icRes.error
  const ignoreCase = icRes.value
  const compiled = compileSearchRegex(pattern, ignoreCase)
  if (!compiled.re) return compiled.error
  const reFlags = compiled.flags
  const globUser = args?.glob ? String(args.glob) : ''
  const glob = globUser ? normalizeGlob(globUser) : ''
  const globMatcher = glob ? compileGlobMatcher(globUser) : null
  if (glob && !globMatcher) return `ERROR: glob 非法：${args.glob}`
  if (globMatcher?.onlyNegative) {
    return `ERROR: glob「${globUser}」只有排除分支（以 ! 开头），没有可命中的正向模式。请写成"*.ts,!vendor/**"或用 exclude 参数。`
  }
  const excludeRe = args?.exclude ? globToRegExp(normalizeGlob(String(args.exclude))) : null
  const foResPre = sanitizeBool(args?.filesOnly, 'filesOnly', false)
  if (foResPre.error) return foResPre.error
  const GREP_MAX_RESULTS_LINES = 200
  const GREP_MAX_RESULTS_FILES = 500
  const maxCap = foResPre.value ? GREP_MAX_RESULTS_FILES : GREP_MAX_RESULTS_LINES
  const maxRes = sanitizeInt(args?.max_results ?? args?.maxResults, { name: 'max_results', fallback: 100, max: maxCap })
  if (maxRes.error) return maxRes.error
  const max = maxRes.value
  const maxClamped = args?.max_results !== undefined && args?.max_results !== null && args?.max_results !== ''
    && Math.floor(Number(args.max_results)) > maxCap
  const aliasNotes = []
  if (args?.maxResults !== undefined && args?.max_results === undefined) {
    aliasNotes.push('maxResults 不是正式参数名，已按 max_results 接受（schema 声明为 max_results）')
  }
  const grepKnown = new Set([
    'pattern', 'path', 'glob', 'ignoreCase', 'literal', 'context', 'filesOnly',
    'includeHidden', 'exclude', 'max_results', 'maxResults'
  ])
  const ignoredArgs = Object.keys(args || {}).filter((k) => !grepKnown.has(k))
  const ctxRes = sanitizeInt(args?.context, { name: 'context', fallback: 0, max: GREP_CONTEXT_MAX })
  if (ctxRes.error) return ctxRes.error
  const context = ctxRes.value
  const contextClamped = args?.context !== undefined && args?.context !== null && args?.context !== '' && Math.floor(Number(args.context)) > GREP_CONTEXT_MAX
  const filesOnly = foResPre.value
  const hdRes = sanitizeBool(args?.includeHidden, 'includeHidden', false)
  if (hdRes.error) return hdRes.error
  const includeHidden = hdRes.value
  const rawPath = args?.path ? String(args.path).replace(/\\/g, '/') : ''
  const root = rawPath ? taskPath(rawPath) : TASK_WORKDIR
  const budgetMs = Number(ctx?.grepTimeBudgetMs) || GREP_TIME_BUDGET_MS
  const startedAt = Date.now()
  let budgetExceeded = false
  let redoSafeAbort = null
  let redoCanaryReject = null
  let skippedBinary = 0
  let skippedMinified = 0
  let skippedLongName = 0
  let excludedFiles = 0
  let skippedOversize = 0
  let longLineFiles = 0
  let matchedFiles = 0
  let unreadableFiles = 0 // L4：relay 读失败/ok:false 的文件数（不静默跳过）
  const hits = []
  const missNote = (why) => (why.length ? `\n（${why.join('；')}）` : '')

  const listing = await remoteListTree(root, includeHidden)
  if (listing.missing) return `ERROR: 路径不存在：${rawPath || root}`

  // ISSUE #216 同口径：用户点名（path 直指 / glob 命中）的 .min.js 不跳过
  const namedByUser = (name) => {
    if (rawPath && path.posix.basename(rawPath) === name) return true
    return !!globMatcher && globMatcher.test(name, name)
  }
  const candidates = []
  if (listing.single) {
    const base = path.posix.basename(root)
    if (globMatcher && !globMatcher.test(base, base)) {
      return `没有匹配「${pattern}」的结果。${missNote([`文件 ${rawPath} 不匹配 glob「${globUser}」`])}`
    }
    candidates.push({ abs: root, rel: relLabel(root), size: -1 })
  } else {
    for (const f of listing.files) {
      const base = path.posix.basename(f.rel)
      if (base.endsWith('.min.js') && !namedByUser(base)) { skippedMinified++; continue }
      if (base.length > 200) { skippedLongName++; continue }
      if (globMatcher && !globMatcher.test(f.rel, base)) continue
      if (excludeRe && globHit(excludeRe, f.rel, base)) { excludedFiles++; continue }
      if (f.size > GREP_MAX_FILE_BYTES) { skippedOversize++; continue }
      candidates.push({ abs: path.posix.join(root, f.rel), rel: relLabel(path.posix.join(root, f.rel)), size: f.size })
    }
  }

  const searchOne = async (c) => {
    if (hits.length >= max) return
    if (budgetExceeded || redoSafeAbort || redoCanaryReject) return
    if (Date.now() - startedAt > budgetMs) { budgetExceeded = true; return }
    let r
    try { r = await relayCall('read_file', { path: c.abs }) } catch { unreadableFiles++; return }
    if (r.ok === false) { unreadableFiles++; return }
    if (r.truncated || (typeof r.size === 'number' && r.size > GREP_MAX_FILE_BYTES)) { skippedOversize++; return }
    const text = Buffer.from(r.content_b64 || '', 'base64').toString('utf8')
    if (text.includes('\u0000')) { skippedBinary++; return }
    matchedFiles++
    const lines = normalizeLinesForGrep(text)
    const m = await runMatchWindows(pattern, lines, () => Math.max(1, budgetMs - (Date.now() - startedAt)), reFlags)
    if (m.ok === false) {
      if (m.reason === 'canary') { redoCanaryReject = m.message; return }
      if (m.reason === 'timeout') redoSafeAbort = { file: c.rel, message: m.message }
    }
    if (m.truncatedLongLines) longLineFiles++
    const matched = m.matched || []
    if (filesOnly) {
      if (matched.length && hits.length < max) hits.push(escapeCtlPath(c.rel))
      return
    }
    for (const i of matched) {
      if (hits.length >= max) return
      if (context > 0) {
        const block = []
        for (let k = Math.max(0, i - context); k < i; k++) block.push(`${escapeCtlPath(c.rel)}-${k + 1}- ${lines[k].trim().slice(0, 200)}`)
        block.push(`${escapeCtlPath(c.rel)}:${i + 1}: ${snippetAround(lines[i], pattern, reFlags)}`)
        for (let k = i + 1; k <= Math.min(lines.length - 1, i + context); k++) {
          block.push(`${escapeCtlPath(c.rel)}-${k + 1}- ${lines[k].trim().slice(0, 200)}`)
        }
        hits.push(block.join('\n'))
      } else {
        hits.push(`${escapeCtlPath(c.rel)}:${i + 1}: ${snippetAround(lines[i], pattern, reFlags)}`)
      }
    }
    if (m.reason === 'budget') budgetExceeded = true
  }

  // 并发读 + 匹配（评测最多 8 路并发请求，取 6 留余量）
  let idx = 0
  const lanes = Array.from({ length: Math.min(6, candidates.length) }, async () => {
    while (idx < candidates.length) {
      if (budgetExceeded || redoSafeAbort || redoCanaryReject || hits.length >= max) return
      const c = candidates[idx++]
      await searchOne(c)
    }
  })
  await Promise.all(lanes)
  const maxHitStopped = hits.length >= max && idx < candidates.length

  // 与本地同口径：一个候选都没进匹配时补跑空输入金丝雀（防灾难正则静默放行）
  if (!redoCanaryReject && matchedFiles === 0 && !literal && !budgetExceeded && !redoSafeAbort) {
    if (await canaryRejected(pattern, reFlags)) {
      redoCanaryReject = '金丝雀预检（本次无候选文件，按空输入补跑）判定为灾难级'
    }
  }
  if (redoCanaryReject) {
    return `ERROR: 该正则在小规模输入上即出现指数级回溯（灾难性回溯 ReDoS 风险），已拒绝执行，避免挂死进程。${redoCanaryReject}。请改写模式（如消除交替歧义 / 加锚点 / 收窄字符类）。`
  }
  const notes = []
  if (compiled.note) notes.push(compiled.note)
  notes.push(...listingNotes(listing))
  if (unreadableFiles) notes.push(`${unreadableFiles} 个文件读失败被跳过（relay 瞬时错误或不可读），命中可能不全`)
  if (budgetExceeded) notes.push(`grep 时间预算 ${Math.round(budgetMs / 1000)}s 已用完，结果可能不全；请缩小 pattern 或加 glob`)
  if (redoSafeAbort) {
    notes.push(`中止：${redoSafeAbort.file} 的匹配 ${redoSafeAbort.message}；结果不完整，请改写 pattern`)
  }
  if (longLineFiles) {
    notes.push(`${longLineFiles} 个文件含 >${GREP_MAX_LINE} 字符的超长行，已按窗口匹配（窗口边界上的跨窗口多字符模式可能漏匹配）`)
  }
  if (!hits.length) {
    const why = []
    if (glob) why.push(`glob「${globUser}」下没有文件命中该模式`)
    if (skippedBinary) why.push(`${skippedBinary} 个二进制文件未读`)
    if (skippedOversize) why.push(`${skippedOversize} 个文件超过单次读取上限 ${Math.round(GREP_MAX_FILE_BYTES / 1024 / 1024)}MB 未读，命中可能在其中（请缩小 path 或用 file_read 分段核查）`)
    if (skippedMinified) why.push(`${skippedMinified} 个 .min.js 压缩产物未搜（如需搜指定文件，用 path 直接指向它，或让 glob 点名该文件）`)
    if (skippedLongName) why.push(`${skippedLongName} 个文件名超过 200 字符未搜`)
    if (excludedFiles) why.push(`exclude「${args?.exclude}」排除了 ${excludedFiles} 个文件`)
    if (!includeHidden) why.push('隐藏目录（以 . 开头）默认不搜，需要时加 includeHidden=true')
    if (ignoredArgs.length) why.push(`未识别的参数 ${ignoredArgs.join(' / ')} 已忽略（可用参数：${[...grepKnown].join(' / ')}）`)
    return clampOutput(`没有匹配「${pattern}」的结果。${missNote(why.concat(aliasNotes, notes))}`)
  }
  if (skippedOversize) notes.push(`${skippedOversize} 个文件超过单次读取上限 ${Math.round(GREP_MAX_FILE_BYTES / 1024 / 1024)}MB 未读，命中可能不全`)
  if (skippedMinified) notes.push(`${skippedMinified} 个 .min.js 压缩产物未搜`)
  if (skippedLongName) notes.push(`${skippedLongName} 个文件名超过 200 字符未搜`)
  if (excludedFiles) notes.push(`exclude 排除了 ${excludedFiles} 个文件`)
  if (maxHitStopped) notes.unshift(`已达 max_results=${max}，其余文件未搜索，结果不完整（需要全量请缩小 path/glob 或调大 max_results）`)
  if (contextClamped) notes.push(`context 已从请求的 ${Math.floor(Number(args.context))} 钳到上限 ${GREP_CONTEXT_MAX}`)
  if (maxClamped) notes.push(`max_results 已从请求的 ${Math.floor(Number(args.max_results))} 钳到上限 ${maxCap}（filesOnly 按文件条数计）`)
  if (ignoredArgs.length) notes.push(`未识别的参数 ${ignoredArgs.join(' / ')} 已忽略（可用参数：${[...grepKnown].join(' / ')}）`)
  notes.push(...aliasNotes)
  const head = `命中 ${hits.length} ${filesOnly ? '个文件' : '条'}${hits.length >= max ? `（已达 max_results=${max} 上限）` : ''}`
  return clampWithMeta(`${head}\n${hits.join('\n')}`, notes)
}
