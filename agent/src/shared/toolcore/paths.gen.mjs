// ⚠ 生成文件，勿手改 —— 改 src/shared/toolcore/paths.ts 后跑 `npm run gen:toolcore`
// 生成器：scripts/gen-toolcore.mjs（用 TS 编译器 API 剥类型，逻辑逐字保留）


function trimTailSep(s, sep) {
  return s.endsWith(sep) ? s.slice(0, -1) : s
}

/** 纯字符串层面的「是否在 base 子树内」（不解析软链接，用于快速拒绝）；ADS 路径恒不在内 */
export function isInside(base, target, sep, caseInsensitive) {
  if (hasAdsSyntax(target, sep)) return false
  return startsWithPath(base, target, sep, caseInsensitive)
}

/** 前缀比较：base 本身或 base 的子路径 */
export function startsWithPath(base, target, sep, caseInsensitive) {
  const b = caseInsensitive ? trimTailSep(base.toLowerCase(), sep) : trimTailSep(base, sep)
  const t = caseInsensitive ? target.toLowerCase() : target
  return t === b || t.startsWith(b + sep)
}

/**
 * NTFS 备用数据流（ADS）语法：`file.txt:stream` / `file.txt::$DATA`。
 *
 * 为什么必须在路径判定层直接拒绝（对抗审查，Windows 实测）：
 * `realpath('a.txt:hidden')` **原样成功**（不抛、不归一），于是「真实路径 + 前缀校验」
 * 整条链都放行 —— file_read 读到的是隐藏流、file_write 落的是新流。越界不是问题
 * （`dir:stream` 的目录 junction 同样会被前缀校验拦住），问题在「不可见通道」：
 * 主流读取 / grep / git / 资源管理器都看不到流内容，审计与权限规则里记的也只是 `a.txt`。
 * NTFS 文件名里冒号只允许出现在盘符位（`C:`，且前一位是字母），其余一律按 ADS 拒绝；
 * 类 Unix 文件名里的冒号合法（`foo:bar.md` 很常见），不做限制。
 */
export function hasAdsSyntax(p, sep) {
  if (sep !== '\\') return false
  // `\\?\C:\x` / `\\.\C:\x` 设备路径前缀不算
  const rest = p.startsWith('\\\\?\\') || p.startsWith('\\\\.\\') ? p.slice(4) : p
  for (let i = 0; i < rest.length; i++) {
    if (rest.charCodeAt(i) !== 0x3a /* ':' */) continue
    if (i === 1 && /[A-Za-z]/.test(rest[0])) continue // 盘符
    return true
  }
  return false
}

/**
 * 取真实路径；路径不存在时退化为「已存在的最近祖先的真实路径 + 剩余部分」。
 * 这样 file_write 新建深层文件时也能得到可靠的真实路径。
 */
export async function realpathNearest(target, io) {
  try {
    return await io.realpath(target)
  } catch {
    const parent = io.dirname(target)
    if (parent === target) return target // 已到根，无法再上溯
    const rpParent = await realpathNearest(parent, io)
    return io.join(rpParent, io.basename(target))
  }
}

/**
 * 把 p 解析到 cwd 之内。越界（含通过 symlink 逃逸）返回 null。
 * 返回的是真实路径（symlink 已展开），可直接交给 fs 使用。
 */
export async function safeResolve(cwd, p, io) {
  const raw = String(p ?? '').trim()
  if (!raw) return null
  // ADS 语法（`a.txt:hidden`）在 realpath 之后仍然存在且能通过前缀校验，必须在入口拒绝
  if (hasAdsSyntax(raw, io.sep)) return null
  const base = await realpathNearest(io.resolve(cwd || io.resolve('.')), io)
  const full = io.resolve(base, raw)
  const real = await realpathNearest(full, io)
  if (!startsWithPath(base, real, io.sep, io.caseInsensitive)) return null
  return real
}

/** 校验 target 落在 base 之内（base 由调用方显式给出，用于「根目录由业务决定」的场景） */
export async function isInsideAsync(base, target, io) {
  if (hasAdsSyntax(String(target ?? '').trim(), io.sep)) return false
  const realBase = await realpathNearest(io.resolve(base), io)
  const realTarget = await realpathNearest(io.resolve(target), io)
  return startsWithPath(realBase, realTarget, io.sep, io.caseInsensitive)
}
