/**
 * toml.mjs —— 最小 TOML 子集解析器（零依赖）
 *
 * 只支持 coder176 配置所需的部分：
 *   - [section] 与 [a.b.c] 点分节
 *   - key = value，value 支持：双引号字符串（含 \" \\ \n 转义）、单引号字符串、
 *     数字（整数/浮点）、布尔、行内数组 [v1, v2]、内联表 { k = v }
 *   - 点分键 `a.b.c = 1` 与点分节 `[a.b.c]` 均展开为嵌套表
 *   - # 注释（整行与行尾）
 * 不支持：多行字符串、日期、嵌套表格数组 [[x]]（用到时再补）。
 *
 * @param {string} text
 * @returns {{ data: Record<string, any>, errors: string[] }}
 */
export function parseToml(text) {
  const data = {}
  /** 由内联表建出来的表节点（ISSUE #215）—— 静态表，不能再被节头「首次声明」 */
  const inlineTables = new WeakSet()
  const errors = []
  let section = data // 当前写入目标（默认根）
  // ISSUE #196：重复键 / 重复节的检测台账，value 为首次出现的行号。
  // keys 用「节对象本身」做外层 Map 的键：同一声明位置只算一次，改名不影响判定。
  const declaredSections = new Map() // 'a.b' → 首次显式声明的行号
  // ISSUE #215：键台账改为**按对象**记账（WeakMap 键是承载该键的那张表）。
  // #196 的版本按「当前 section 对象」记账，等价于「同一声明位置内才算重复」，
  // 于是 `t = {x=1}` + `[t]` + `x=2`、`a.b=1` + `[a]` + `b=2` 两条路径全部绕过。
  // TOML 的定义是「同一张表内同一键名」，按对象记才对得上。
  const declaredKeys = new WeakMap() // 表对象 → Map(key → 行号)
  const keysOf = (node) => {
    if (!declaredKeys.has(node)) declaredKeys.set(node, new Map())
    return declaredKeys.get(node)
  }
  /** 记一次键声明；已被声明过则返回首次行号（调用方据此报错），否则返回 0 */
  const markKey = (table, key, line) => {
    const seen = keysOf(table)
    if (seen.has(key)) return seen.get(key)
    seen.set(key, line)
    return 0
  }
  /** 键已存在于表上（内联表赋值留下的，没有行号台账）→ 返回 true */
  const ownsKey = (table, key) => Object.prototype.hasOwnProperty.call(table, key)

  // R6（monkey6）：剥 UTF-8 BOM —— Windows 记事本等工具保存的配置常带 BOM，
  // 不剥的话首行键名会带 \uFEFF 前缀，静默丢配置（default_provider 读不到）。
  const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]
    let line = raw.trim()
    if (!line || line.startsWith('#')) continue

    // 节头 [a.b.c]
    const secMatch = line.match(/^\[([^\]]+)\]$/)
    if (secMatch) {
      const path = secMatch[1].split('.').map((s) => s.trim().replace(/^["']|["']$/g, ''))
      if (path.some((p) => !p)) {
        errors.push(`第 ${i + 1} 行：空的节名「${secMatch[1]}」`)
        continue
      }
      // M6（monkey6）：__proto__ 键会触达对象原型链 —— `[__proto__.x]` 会把后续键写进
      // Object.prototype（全局原型污染，一个配置文件就能改变整个进程的行为）。拒绝并记录。
      if (path.some((p) => p === '__proto__')) {
        errors.push(`第 ${i + 1} 行：节名不允许使用保留键「__proto__」`)
        continue
      }
      const key = path.join('.')
      // ISSUE #196：重复节此前静默合并（`[s]` 写两次 → 后者并进前者，errors 为空）。
      // TOML 规范里重复定义表是错误；静默合并会让用户以为第二次的配置生效了。
      // 例外：隐式表（只被点分键 / 子节创建、从未以节头显式声明）允许之后再显式声明一次。
      const prevSec = declaredSections.get(key)
      if (prevSec) {
        errors.push(`第 ${i + 1} 行：节「${secMatch[1]}」重复定义（首次在第 ${prevSec} 行），后一处不生效`)
        continue
      }
      const existing = walkTables(data, path, inlineTables)
      // ISSUE #215：内联表建出来的表节点记进 inlineTables。
      // `[a]` 与其**祖先**内联表（`a.b = 1` 之后的 `[a]`）算往静态表上追加 → 重复定义；
      // 但 `[a.b]` 追加进它内部 TOML 是允许的（`[t.s]` 只有在 `s` 已存在时才算重复，届时会被
      // declaredSections 拦下）。
      if (existing && inlineTables.has(existing.node) && existing.node !== data) {
        errors.push(`第 ${i + 1} 行：节「${secMatch[1]}」已由内联表定义，此处重复定义，后一处不生效`)
        continue
      }
      declaredSections.set(key, i + 1)
      const r = descend(data, path)
      if (r.conflict) {
        errors.push(`第 ${i + 1} 行：节「${secMatch[1]}」与已有${r.conflict}冲突`)
        continue
      }
      section = r.node
      continue
    }

    // key = value
    const eq = line.indexOf('=')
    if (eq < 0) {
      errors.push(`第 ${i + 1} 行：无法解析「${raw.trim().slice(0, 40)}」（缺少 =）`)
      continue
    }
    const key = line.slice(0, eq).trim().replace(/^["']|["']$/g, '')
    let valueText = line.slice(eq + 1).trim()
    // 行尾注释：只在字符串外切割（简单实现：从左向右扫描，跳出引号后遇 # 截断）
    valueText = stripTrailingComment(valueText)
    if (!key) {
      errors.push(`第 ${i + 1} 行：空的键名`)
      continue
    }
    // 点分键（`providers.openai.api_key = "..."`）按 TOML 规范展开成嵌套表。
    // 不展开会存成字面键名 "providers.openai.api_key"，config.mjs 读 raw.providers
    // 拿到 undefined —— 用户配的 provider 整段消失，且 errors 为空、无从排查。
    const keyPath = key.includes('.') && !/^["']/.test(line.slice(0, eq).trim())
      ? key.split('.').map((x) => x.trim().replace(/^["']|["']$/g, ''))
      : [key]
    if (keyPath.some((k) => k === '__proto__')) {
      errors.push(`第 ${i + 1} 行：键名不允许使用保留键「__proto__」`)
      continue
    }
    if (keyPath.some((k) => !k)) {
      errors.push(`第 ${i + 1} 行：空的键名`)
      continue
    }
    const target = descend(section, keyPath.slice(0, -1))
    if (target.conflict) {
      errors.push(`第 ${i + 1} 行：键「${key}」与已有${target.conflict}冲突`)
      continue
    }
    const leaf = keyPath[keyPath.length - 1]
    // ISSUE #196：同一节内同名键此前静默覆盖（后值胜），errors 为空 —— 用户改配置
    // 忘了删旧行时，看到的是「保存成功 + 行为没变」。改为记录错误并保留首次的值。
    // ISSUE #215：按「承载该键的那张表」记账（target.node 才是真正被写的位置）。
    // 内联表赋值不走台账（parseValue 里建对象），所以额外看 own property。
    const firstLine = markKey(target.node, leaf, i + 1)
    if (firstLine) {
      errors.push(`第 ${i + 1} 行：键「${key}」重复定义（首次在第 ${firstLine} 行），后一处被忽略`)
      continue
    }
    if (ownsKey(target.node, leaf)) {
      errors.push(`第 ${i + 1} 行：键「${key}」已由内联表 / 点分键定义过，此处重复定义，后一处被忽略`)
      continue
    }
    try {
      target.node[leaf] = parseValue(valueText, inlineTables)
    } catch (e) {
      errors.push(`第 ${i + 1} 行：值解析失败（${e?.message || e}）`)
    }
  }
  return { data, errors }
}

/**
 * 沿路径取到表节点（ISSUE #215 辅助）。任何一级不存在或不是表 → null。
 * `viaInline` = 路径上（含末端）有表节点是由内联表建出来的。
 * @returns {{ node: Record<string, any>, viaInline: boolean } | null}
 */
function walkTables(data, path, inlineTables) {
  let node = data
  let viaInline = false
  for (const p of path) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return null
    if (!Object.prototype.hasOwnProperty.call(node, p)) return null
    node = node[p]
    if (inlineTables.has(node)) viaInline = true
  }
  if (!node || typeof node !== 'object' || Array.isArray(node)) return null
  return { node, viaInline }
}



/**
 * 沿点分路径逐级建表，返回叶子节点。
 *
 * 路径上遇到**标量**（非表）时返回 conflict 由调用方记录 error —— 不能像旧实现那样
 * 直接 `node[p] = {}` 覆盖：`a = 1` 后再写 `[a]`/`a.b` 会把用户已配的值静默清空。
 * @returns {{ node: Record<string, any> } | { node: null, conflict: string }}
 */
function descend(root, path) {
  let node = root
  for (const p of path) {
    const cur = node[p]
    if (cur === undefined) node = node[p] = {}
    else if (typeof cur === 'object' && cur !== null && !Array.isArray(cur)) node = cur
    else return { node: null, conflict: `的同名值（${typeof cur === 'string' ? '「' + cur.slice(0, 20) + '」' : JSON.stringify(cur)}）` }
  }
  return { node }
}

/**
 * 去掉最外层 [ ] / { } 后按顶层分隔符切分。
 * 引号内、以及嵌套的 [] / {} 内的逗号与换行都不切 —— 否则 `[1, [2, 3]]` 会被切碎。
 */
function splitTopLevel(s) {
  const open = s[0]
  const close = open === '[' ? ']' : '}'
  const inner = s.slice(1, s.endsWith(close) ? -1 : undefined).trim()
  if (!inner) return []
  const sep = open === '[' ? ',' : ','
  const parts = []
  let buf = ''
  let depth = 0
  let inStr = false
  let quote = ''
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i]
    if (inStr) {
      buf += c
      if (c === '\\') buf += inner[++i] || ''
      else if (c === quote) inStr = false
    } else if (c === '"' || c === "'") { inStr = true; quote = c; buf += c }
    else if (c === '[' || c === '{') { depth++; buf += c }
    else if (c === ']' || c === '}') { depth--; buf += c }
    else if (c === sep && depth === 0) { parts.push(buf.trim()); buf = '' }
    else buf += c
  }
  if (buf.trim()) parts.push(buf.trim())
  return parts
}

/**
 * 括号是否配平（引号内的括号不计）。
 * 此前内联表只用 `endsWith('}')` 判断闭合，`{ s = "}" }` 恰好以 `"` 结尾能蒙对，
 * 但 `{ s = "}" }` 这类形态一旦尾字符不是 `}` 就整串被拒；数组分支干脆不校验，
 * `a = [1, 2` 静默补全成 `[1, 2]`，`a = [1, 2]]` 变成 `[1, "2]"]`。
 */
function bracketsBalanced(s) {
  let depth = 0
  let inStr = false
  let quote = ''
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (inStr) {
      if (c === '\\') i++
      else if (c === quote) inStr = false
      continue
    }
    if (c === '"' || c === "'") { inStr = true; quote = c }
    else if (c === '[' || c === '{') depth++
    else if (c === ']' || c === '}') {
      depth--
      if (depth < 0) return false
    }
  }
  return depth === 0
}

/** 在引号外裁掉行尾 # 注释 */
function stripTrailingComment(s) {
  let inStr = false
  let quote = ''
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (inStr) {
      if (c === '\\') i++
      else if (c === quote) inStr = false
    } else if (c === '"' || c === "'") {
      inStr = true
      quote = c
    } else if (c === '#') {
      return s.slice(0, i).trim()
    }
  }
  return s.trim()
}

function parseValue(s, inlineTables) {
  if (s === '' ) throw new Error('空值')
  if (s === 'true') return true
  if (s === 'false') return false
  if (s.startsWith('"')) return JSON.parse(s.replace(/\n/g, '\\n')) // TOML 基本字符串 ≈ JSON（按需转义）
  // 单引号字符串：此前不校验闭合，`a = 'oops` 会静默取到 "oops"（双引号同样输入
  // 却报 Unterminated string）—— 同一类错两种行为，用户无从判断配置是否被截断。
  if (s.startsWith("'")) {
    if (s.length < 2 || !s.endsWith("'")) throw new Error('字符串未闭合')
    return s.slice(1, -1)
  }
  if (s.startsWith('[')) {
    if (!bracketsBalanced(s)) throw new Error('数组未闭合')
    return splitTopLevel(s).map((it) => parseValue(it, inlineTables))
  }
  // 内联表 `{ k = v, ... }`：此前落到「裸字符串」分支，整串原样返回，
  // `t = { x = 1 }` 得到字符串 "{ x = 1 }" —— 与 TOML 规范不符，调用方拿到 string
  // 而非对象，只能静默失败。值为 `{}` 时是空表。
  if (s.startsWith('{')) {
    if (!bracketsBalanced(s)) throw new Error('内联表未闭合')
    const out = {}
    inlineTables?.add(out)
    for (const part of splitTopLevel(s)) {
      const eq = part.indexOf('=')
      if (eq < 0) throw new Error(`内联表项缺少 =：${part.slice(0, 20)}`)
      const k = part.slice(0, eq).trim().replace(/^["']|["']$/g, '')
      if (!k) throw new Error('内联表项键名为空')
      // 条目键与顶层键同一套规则：点分键展开、__proto__ 拒绝（此前内联表里
      // `a = { b.c = 1 }` 会存成字面键 "b.c"，与 `a.b.c = 1` 结果不一致）
      const kp = k.includes('.') ? k.split('.').map((x) => x.trim().replace(/^["']|["']$/g, '')) : [k]
      if (kp.some((x) => x === '__proto__')) throw new Error('内联表项不允许使用保留键「__proto__」')
      if (kp.some((x) => !x)) throw new Error('内联表项键名为空')
      const t = descend(out, kp.slice(0, -1))
      if (t.conflict) throw new Error(`内联表项「${k}」与已有${t.conflict}冲突`)
      const leafKey = kp[kp.length - 1]
      // ISSUE #215：`{ x = 1, x = 2 }` 此前后者胜、errors 为空。TOML 禁止重复键。
      if (Object.prototype.hasOwnProperty.call(t.node, leafKey)) throw new Error(`内联表项「${k}」重复定义`)
      t.node[leafKey] = parseValue(part.slice(eq + 1).trim(), inlineTables)
    }
    return out
  }
  const n = Number(s)
  if (Number.isFinite(n)) return n
  // 裸字符串（TOML 严格模式不允许，这里宽容接受，降低用户配置门槛）
  return s
}
