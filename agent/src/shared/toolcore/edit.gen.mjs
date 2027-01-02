// ⚠ 生成文件，勿手改 —— 改 src/shared/toolcore/edit.ts 后跑 `npm run gen:toolcore`
// 生成器：scripts/gen-toolcore.mjs（用 TS 编译器 API 剥类型，逻辑逐字保留）


const isWs = (c) =>
  c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f' || c === '\v'

/** 字面量命中区段（单趟 indexOf 循环，替代 split 计数；非重叠） */
function exactSpans(text, oldS) {
  const spans = []
  let from = 0
  for (;;) {
    const at = text.indexOf(oldS, from)
    if (at === -1) break
    spans.push([at, at + oldS.length])
    from = at + oldS.length
  }
  return spans
}

/** 按升序非重叠区段把 text 里的命中替换成 newS（字面量，无 $ 解释） */
function spliceSpans(text, spans, newS) {
  let out = ''
  let prev = 0
  for (const [s, e] of spans) {
    out += text.slice(prev, s) + newS
    prev = e
  }
  return out + text.slice(prev)
}

/** 下标 → 1-based 行号 */
function lineOf(text, at) {
  let n = 1
  for (let i = 0; i < at && i < text.length; i++) if (text[i] === '\n') n++
  return n
}

/** 行号 ± 上下文片段（回执用，截断防过长） */
function candidateAt(text, at) {
  const line = lineOf(text, at)
  const start = text.lastIndexOf('\n', Math.max(0, at - 1)) + 1
  let end = text.indexOf('\n', at)
  if (end === -1) end = text.length
  const snippet = text.slice(start, end).slice(0, 120)
  return { line, snippet }
}

// ── L2：空白归一匹配 ──────────────────────────────────────────────
// 双指针对齐：oldS 的空白游程与 text 的空白游程**换行数必须相等**（保 line 结构），
// 横向空白长度/制表符差异容忍；非空白字符逐字相等。缩进漂移 / 尾空白 / CRLF 都覆盖。
// S7 守卫：词间同行横向游程不可缩零（token 合并绝不匹配）；前导/尾部/跨线容错不变。

/** 从 start 起按空白游程等价匹配 oldS，返回 text 里的终点（失配 -1） */
function wsMatchEnd(text, oldS, start) {
  let i = start
  let j = 0
  while (j < oldS.length) {
    if (isWs(oldS[j])) {
      const runStartJ = j
      let nlOld = 0
      while (j < oldS.length && isWs(oldS[j])) {
        if (oldS[j] === '\n') nlOld++
        j++
      }
      const runStartI = i
      let nlText = 0
      while (i < text.length && isWs(text[i])) {
        if (text[i] === '\n') nlText++
        i++
      }
      if (nlOld !== nlText) return -1
      // S7 保守守卫（Owner 裁决方案 a）：**词间同行**横向空白游程在 text 不可缩零——
      // 'return x' ↔ 'returnx' 是 token 合并（语义变更），绝不匹配。空格可胖可瘦
      // （长度 / tab↔space 差异容忍）但不可消失。前导缩进 / 尾部空白 / 跨线游程
      // （有换行分隔，无 token 合并风险）容错不变。
      if (runStartJ > 0 && j < oldS.length && nlOld === 0 && i === runStartI) return -1
    } else {
      if (i >= text.length || text[i] !== oldS[j]) return -1
      i++
      j++
    }
  }
  return i
}

/** L2 候选：以 oldS 首个非空白字符在 text 的出现位置锚定，回溯对齐前导空白游程 */
function wsFlexibleSpans(text, oldS) {
  let firstNonWs = -1
  let leadNl = 0
  for (let k = 0; k < oldS.length; k++) {
    if (!isWs(oldS[k])) {
      firstNonWs = k
      break
    }
    if (oldS[k] === '\n') leadNl++
  }
  if (firstNonWs < 0) return [] // 全空白 oldS 不做模糊匹配
  const fc = oldS[firstNonWs]
  const spans = []
  const seen = new Set()
  let from = 0
  for (;;) {
    const p = text.indexOf(fc, from)
    if (p === -1) break
    from = p + 1
    let s = p
    if (firstNonWs > 0) {
      // oldS 有前导空白：回溯 text 空白游程，换行数须与 oldS 前导一致。
      // 回溯到「再退一个换行就超过 leadNl」即停 —— 否则单行 old 会跨过行首换行，
      // 把上一行尾部也算进前导空白，导致 nl 超限被弃、漏掉后续行的命中。
      let nl = 0
      while (s > 0 && isWs(text[s - 1])) {
        if (text[s - 1] === '\n') {
          if (nl >= leadNl) break
          nl++
        }
        s--
      }
      if (nl !== leadNl) continue
    }
    if (seen.has(s)) continue
    const end = wsMatchEnd(text, oldS, s)
    if (end >= 0) {
      seen.add(s)
      spans.push([s, end])
    }
  }
  return spans
}

// ── L3：行锚定模糊对齐 ────────────────────────────────────────────
// 首尾行核（去横向空白）精确 + 行数一致 + interior 相似度≥0.8 且模糊行≤1/3。
// 唯一窗口才命中；多窗口硬拒。锚定窗口边界由行数锁死，不跨窗。

const stripH = (s) => s.replace(/^[ \t\r\f\v]+|[ \t\r\f\v]+$/g, '')

/** 归一化 Levenshtein 相似度（0~1）；长度差过大直接 0，超长核要求精确 */
function lineSimilarity(a, b) {
  if (a === b) return 1
  if (!a.length || !b.length) return 0
  if (Math.abs(a.length - b.length) > Math.max(a.length, b.length) * 0.5) return 0
  if (a.length > 300 || b.length > 300) return 0
  const m = a.length
  const n = b.length
  let prev = Array.from({ length: n + 1 }, (_, j) => j)
  for (let i = 1; i <= m; i++) {
    const cur = [i]
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    prev = cur
  }
  return 1 - prev[n] / Math.max(m, n)
}

function splitLines(text) {
  const out = []
  let start = 0
  for (let i = 0; i <= text.length; i++) {
    if (i === text.length || text[i] === '\n') {
      const raw = text.slice(start, i)
      out.push({ start, end: i, core: stripH(raw) })
      start = i + 1
    }
  }
  return out
}

/** L3 候选窗口（行锚定）；返回 [spanStart, spanEnd] 列表 */
function anchoredSpans(text, oldS) {
  const oldLines = oldS.split('\n').map(stripH)
  const k = oldLines.length
  if (k < 2) return []
  if (!oldLines[0] || !oldLines[k - 1]) return [] // 首尾行核为空不锚定
  const lines = splitLines(text)
  const firstCore = oldLines[0]
  const lastCore = oldLines[k - 1]
  const interiorN = k - 2
  // 模糊行预算：≤1/3，但小窗口至少容 1 行（否则 2~3 行 interior 的常见编辑永远过不了 L3）
  const fuzzyBudget = Math.max(1, Math.floor(interiorN / 3))
  const spans = []
  const endsWithNl = oldS.endsWith('\n')
  for (let i = 0; i + k <= lines.length; i++) {
    if (lines[i].core !== firstCore || lines[i + k - 1].core !== lastCore) continue
    let fuzzy = 0
    let ok = true
    for (let j = 1; j < k - 1; j++) {
      const sim = lineSimilarity(oldLines[j], lines[i + j].core)
      if (sim < 0.8) {
        ok = false
        break
      }
      if (sim < 1) fuzzy++
    }
    if (!ok || fuzzy > fuzzyBudget) continue
    const spanStart = lines[i].start
    let spanEnd = lines[i + k - 1].end
    if (endsWithNl && i + k < lines.length) spanEnd = lines[i + k].start
    else if (endsWithNl) spanEnd = text.length
    spans.push([spanStart, spanEnd])
  }
  return spans
}

/**
 * 字面量替换：oldStr → newStr，`$` 系列一律不解释。
 * replace_all=false 时只替换第一次出现；出现多次则要求调用方显式 replace_all。
 * opts.fallback=true 启用 L2/L3 降级（仅 replace_all=false）；缺省纯 L1（既有语义）。
 */
export function applyEdit(
  text,
  oldStr,
  newStr,
  replaceAll = false,
  opts = {}
) {
  const oldS = String(oldStr ?? '')
  const newS = String(newStr ?? '')
  if (!oldS) return { ok: false, reason: 'empty-old', count: 0, message: 'old_string must not be empty' }

  // L1：精确字面量（单趟 span 收集）
  const l1 = exactSpans(text, oldS)
  if (l1.length > 0) {
    if (l1.length > 1 && !replaceAll) {
      return {
        ok: false,
        reason: 'ambiguous',
        count: l1.length,
        message: `old_string matches ${l1.length} times`,
        candidates: l1.slice(0, 8).map(([s]) => candidateAt(text, s))
      }
    }
    const use = replaceAll ? l1 : [l1[0]]
    return { ok: true, text: spliceSpans(text, use, newS), count: replaceAll ? l1.length : 1, level: 'L1', spans: use }
  }

  // 降级阶梯（opt-in，仅单处替换；批量替换必须精确）
  if (opts.fallback && !replaceAll) {
    const l2 = wsFlexibleSpans(text, oldS)
    if (l2.length === 1) {
      return { ok: true, text: spliceSpans(text, l2, newS), count: 1, level: 'L2', spans: l2 }
    }
    if (l2.length > 1) {
      return {
        ok: false,
        reason: 'ambiguous',
        count: l2.length,
        message: `old_string matches ${l2.length} times after whitespace normalization`,
        candidates: l2.slice(0, 8).map(([s]) => candidateAt(text, s))
      }
    }
    const l3 = anchoredSpans(text, oldS)
    if (l3.length === 1) {
      return { ok: true, text: spliceSpans(text, l3, newS), count: 1, level: 'L3', spans: l3 }
    }
    if (l3.length > 1) {
      return {
        ok: false,
        reason: 'ambiguous',
        count: l3.length,
        message: `old_string matches ${l3.length} anchored windows`,
        candidates: l3.slice(0, 8).map(([s]) => candidateAt(text, s))
      }
    }
  }

  // 全失败：失配回执带锚定候选行号（模型一次修正）
  const candidates = fallbackCandidates(text, oldS)
  return {
    ok: false,
    reason: 'not-found',
    count: 0,
    message: 'old_string not found',
    candidates: candidates.length ? candidates : undefined
  }
}

/** 失配提示：首行核命中的行（行锚定候选），供模型定位漂移位置 */
function fallbackCandidates(text, oldS) {
  const firstCore = stripH(oldS.split('\n')[0] || '')
  if (!firstCore) return []
  const out = []
  const lines = splitLines(text)
  for (const ln of lines) {
    if (ln.core === firstCore || (firstCore.length >= 6 && ln.core.includes(firstCore))) {
      out.push({ line: lineOf(text, ln.start), snippet: text.slice(ln.start, ln.end).slice(0, 120) })
      if (out.length >= 8) break
    }
  }
  return out
}
