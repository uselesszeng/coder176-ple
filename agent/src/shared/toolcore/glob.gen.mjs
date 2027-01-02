// ⚠ 生成文件，勿手改 —— 改 src/shared/toolcore/glob.ts 后跑 `npm run gen:toolcore`
// 生成器：scripts/gen-toolcore.mjs（用 TS 编译器 API 剥类型，逻辑逐字保留）
// ============ glob 模式编译（两端唯一真值）============
// 背景（ISSUE #292）：`globToRegExp` 此前是 grep.ts（桌面端）与 cli/lib/tools.mjs 各一份。
// #185（大小写）、#188（字符类）、#206（`]` 闭合）、#208（`[`/`]` 对称）只落在 CLI 侧，
// 桌面端一次都没同步 —— 于是同一个模式两端给出不同结论：
//   `[a-c].ts`：CLI 命中 a.ts / b.ts，桌面端解析成字面量 `\[a-c\]`，恒 0 命中。
// 这类「静默 0 命中」比报错更糟：模型据此断言「文件不存在」。
//
// 边界：共享的是**模式 → 正则**这一步（纯函数，无 fs 依赖）。
// 遍历、读文件、限额仍在各自运行时（见 index.ts 的边界说明）。

/** 按**顶层**逗号切分多模式：`*.{jsx,ts},*.vue` → ['*.{jsx,ts}', '*.vue'] */
export function splitTopLevel(glob) {
  const out = []
  let depth = 0
  let cur = ''
  for (const ch of String(glob || '')) {
    if (ch === '{') depth++
    else if (ch === '}') depth = Math.max(0, depth - 1)
    if (ch === ',' && depth === 0) {
      out.push(cur)
      cur = ''
    } else {
      cur += ch
    }
  }
  out.push(cur)
  return out.map((s) => s.trim()).filter(Boolean)
}

export function splitGlobNegation(glob) {
  const pos = []
  const neg = []
  for (const raw of splitTopLevel(glob)) {
    if (raw.startsWith('!!')) pos.push(raw.slice(1))
    else if (raw.startsWith('!')) neg.push(raw.slice(1))
    else pos.push(raw)
  }
  return { positive: pos.filter(Boolean), negative: neg.filter(Boolean) }
}

/**
 * 单分支归一：剥前导 `./`（ISSUE #220）、扩展名简写（`ts` / `.ts` → `*.ts`）。
 * 不处理 `!` 前缀 —— 那是 splitGlobNegation 的职责。
 */
export function normalizeGlobBranch(raw) {
  const g = String(raw ?? '').replace(/^(?:\.\/)+/, '')
  return /^\.[A-Za-z0-9_-]{1,16}$/.test(g) ? `*${g}` : /^[A-Za-z0-9_-]{1,16}$/.test(g) ? `*.${g}` : g
}

/** 正负分支一起归一；`!` 与 `./` 都在这里收口，两端调用方不必各剥一次 */
export function normalizeGlob(glob) {
  return splitGlobNegation(String(glob || '')).positive.map(normalizeGlobBranch).join(',')
}

/**
 * ISSUE #185：匹配大小写跟宿主文件系统一致。
 * 写死 `i` 会让 Linux 上 `*.txt` 命中 `A.TXT`；反向则让 `*.TS` 命中一堆 `.ts`。
 */
const FS_CASE_INSENSITIVE = process.platform === 'win32' || process.platform === 'darwin'

/**
 * ISSUE #188：校验字符类正文能否交给 RegExp。
 * 位置非法的 `-`（`[a-]` / `[-a]`）与反向区间（`[z-a]`）会让 new RegExp 抛错，
 * 抛错后只报「glob 非法」，看不出是方括号写坏了。这类写法按字面量处理，与 shell glob 一致。
 */
function validCharClass(body) {
  const plain = body.replace(/\\(.)/g, '$1')
  for (let i = 0; i < plain.length; i++) {
    if (plain[i] !== '-') continue
    if (i === 0 || i === plain.length - 1) return false
    if (plain[i - 1] > plain[i + 1]) return false
  }
  return true
}

/**
 * ISSUE #206：字符类的闭合 `]` 位置。POSIX 约定首字符可以是 `]`（`[]a]` = 「] 或 a」），
 * 所以查找起点是 `start+2`。未闭合返回 -1（交给兜底只转义 `[` 自身）。
 */
function findClassEnd(g, start) {
  for (let j = start + 2; j < g.length; j++) if (g[j] === ']') return j
  return -1
}

/** 字符类非法时整段按字面量转义，保证 `[` 与 `]` 对称（#208） */
function escapeLiteral(raw) {
  return raw.replace(/[.+^${}()|[\]\\]/g, '\\$&')
}

/**
 * 花括号分支的闭合位置：按嵌套层级配对（ISSUE #292）。
 * 旧实现用 `g.indexOf('}', i)` 取第一个 `}`，`{a,{b,c}}` 会被切成 `a` 和 `{b`，
 * 展开成 `(?:a|\{b|c)` —— 三个候选全部失配，且不报错。
 * 未闭合返回 -1（此时 `{` 按字面量处理，与 shell 一致）。
 */
function findBraceEnd(g, start) {
  let depth = 0
  for (let j = start; j < g.length; j++) {
    if (g[j] === '{') depth++
    else if (g[j] === '}') {
      depth--
      if (depth === 0) return j
    }
  }
  return -1
}

/**
 * 把花括号体按顶层逗号切成候选，每个候选**递归展开**（支持嵌套）。
 * `{a,{b,c}}` → ['a', 'b', 'c']。候选里允许再含通配符，交给调用方整体编译。
 */
function splitBraceAlts(body) {
  const out = []
  let depth = 0
  let cur = ''
  for (const ch of body) {
    if (ch === '{') depth++
    else if (ch === '}') depth--
    if (ch === ',' && depth === 0) {
      out.push(cur)
      cur = ''
    } else {
      cur += ch
    }
  }
  out.push(cur)
  return out
}

/**
 * 单个候选：含嵌套 `{` 时递归展开，否则按字面量转义。
 * 空候选（`a{b }c`）合法，展开成空串 —— 与 shell / picomatch 一致。
 */
function braceAltToRegex(alt) {
  if (!alt.includes('{')) return alt.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  return globBodyToRegex(alt)
}

/** 把一段（不含顶层逗号语义的）模式转成正则正文 */
function globBodyToRegex(g) {
  let out = ''
  for (let i = 0; i < g.length; i++) {
    const c = g[i]
    if (c === '*') {
      if (g[i + 1] === '*') {
        if (g[i + 2] === '/') {
          out += '(?:[^/]+/)*'
          i += 2
        } else {
          out += '.*'
          i += 1
        }
      } else {
        out += '[^/]*'
      }
    } else if (c === '?') {
      out += '[^/]'
    } else if (c === '{') {
      const end = findBraceEnd(g, i)
      if (end < 0) {
        out += '\\{'
      } else {
        // 候选里可能再含通配符（`{*,a}`），整体交给 globBodyToRegex 递归
        out += `(?:${splitBraceAlts(g.slice(i + 1, end)).map(braceAltToRegex).join('|')})`
        i = end
      }
    } else if (c === '[' && findClassEnd(g, i) > 0) {
      const end = findClassEnd(g, i)
      const body = g.slice(i + 1, end)
      const negate = body[0] === '!' || body[0] === '^'
      const cls = (negate ? body.slice(1) : body).replace(/[\\\]^]/g, '\\$&')
      if (cls && validCharClass(cls)) {
        out += `[${negate ? '^' : ''}${cls}]`
      } else {
        out += escapeLiteral(g.slice(i, end + 1))
      }
      i = end
    } else if (c === '/') {
      out += '/'
    } else {
      // `!` 必须转义：`!!a.ts`（字面量 `!a.ts`）在正则里是 `(?!a)` 负向断言，恒不命中
      out += c.replace(/!|[.+.$^()|[\]\\]/g, '\\$&')
    }
  }
  return out
}

/**
 * glob → 正则。返回 null 表示模式非法（调用方按既有口径报「glob 非法」）。
 *
 * 语义：`*` 不跨 `/`、`**` 跨、`?` 单字符、`{a,b}` 多选（可嵌套）、`[a-z]` 字符类（可取反）、
 * 顶层逗号分隔多模式。无 `/` 的模式只匹配文件名（任意深度），有 `/` 的匹配相对路径。
 */
export function globToRegExp(glob) {
  const parts = splitTopLevel(String(glob || ''))
  if (!parts.length) return null
  const branches = parts.map((g) => {
    const body = globBodyToRegex(g)
    return g.includes('/') ? `^${body}$` : `^(?:[^/]+/)*${body}$`
  })
  try {
    return new RegExp(branches.join('|'), FS_CASE_INSENSITIVE ? 'i' : '')
  } catch {
    return null
  }
}

/**
 * 把（可能含负向分支的）glob 编译成「命中判定」。
 * 返回 null 表示模式非法；只给负向分支时 `onlyNegative=true`，由调用方给出归因。
 * 归一只在判正负之后做 —— 否则 `!*.md` 会被当成扩展名简写 `*.!md`。
 */
export function compileGlobMatcher(glob, opts = {}) {
  const { positive: rawPos, negative: rawNeg } = splitGlobNegation(String(glob || ''))
  const positive = rawPos.map((g) => (opts.literal ? g : normalizeGlobBranch(g)))
  const negative = rawNeg.map(normalizeGlobBranch).filter(Boolean)
  const posRe = positive.length ? globToRegExp(positive.join(',')) : null
  const negRe = negative.length ? globToRegExp(negative.join(',')) : null
  if (positive.length && !posRe) return null
  if (negative.length && !negRe) return null
  return {
    onlyNegative: !positive.length,
    test: (relPath, name) => {
      const hit = (re) => !!re && (re.test(relPath) || re.test(name))
      if (hit(negRe)) return false
      return hit(posRe)
    }
  }
}
