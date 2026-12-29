// ⚠ 生成文件，勿手改 —— 改 src/shared/toolcore/tlog.ts 后跑 `npm run gen:toolcore`
// 生成器：scripts/gen-toolcore.mjs（用 TS 编译器 API 剥类型，逻辑逐字保留）


/** 值里出现空格/引号就加引号并转义，保证一行可被 grep 切分 */
function quote(v) {
  return /[\s"\\]/.test(v) ? `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"` : v
}

export function formatToolLog(line) {
  const parts = [`[tool] name=${quote(String(line.tool || '?'))}`]
  if (line.conv) parts.push(`conv=${quote(String(line.conv))}`)
  if (line.target) parts.push(`target=${quote(String(line.target))}`)
  if (line.status) parts.push(`status=${line.status}`)
  if (line.detail) parts.push(`detail=${quote(String(line.detail))}`)
  return parts.join(' ')
}
