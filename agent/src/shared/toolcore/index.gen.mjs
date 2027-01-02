// ⚠ 生成文件，勿手改 —— 改 src/shared/toolcore/index.ts 后跑 `npm run gen:toolcore`
// 生成器：scripts/gen-toolcore.mjs（用 TS 编译器 API 剥类型，逻辑逐字保留）
// ============ toolcore：Desktop 与 CLI 共用的工具判定 ============
// 为什么存在（ISSUE #100）：`src/main/tools/*` 与 `cli/lib/tools.mjs` 是两套独立实现，
// 路径校验、权限、替换语义已经出现可复现的差异（见 #96 #97 #98）——
// 安全关键逻辑有两个真值来源，修一处漏一处。
//
// 边界（刻意画在这里）：
//   共享的是**判定**：路径能不能出工作区、替换怎么落字面量、命令算不算危险、限额多少、日志长什么样。
//   不共享的是**执行**：备份/快照/文件锁/确认弹窗/子进程管理仍留在各自运行时 ——
//   那些和 Electron、会话、UI 强耦合，硬抽会抽出一个谁都不认的中间层。
//
// CLI 侧同目录下的 `*.mjs` 由 `scripts/gen-toolcore.mjs` 从这些 .ts **剥类型**生成
// （只删类型节点，逻辑逐字保留），因为 CLI 是零依赖 ESM、不经打包器。
// `npm run gen:toolcore --check` 与单测锁住「手改 .mjs 就失败」。

export { safeResolve, isInside, isInsideAsync, realpathNearest, startsWithPath } from './paths.gen.mjs'
export { applyEdit } from './edit.gen.mjs'
export { isDangerous, isDangerousUnix, DANGER_PATTERN_GIT, DANGER_PATTERN_GIT_CLEAN, DANGER_PATTERN_COMMON, DANGER_PATTERN_INSTALL, DANGER_PATTERN_WINDOWS, normalizeDangerText, dangerReason, judgeDangerous, checkDangerBudget, withDangerBudget, DangerBudgetExceeded, DANGER_GUARD_MAX_CHARS, DANGER_GUARD_DEADLINE_MS, DANGER_GUARD_MEMO_TTL_MS } from './danger.gen.mjs'
export { MAX_READ_BYTES, MAX_TOOL_OUT, MAX_WRITE_BYTES, WRITE_LIMIT_HINT, DEFAULT_COMMAND_TIMEOUT_MS, MAX_COMMAND_TIMEOUT_MS, clampOutput, clampWithMeta, META_MAX_CHARS, normalizeTimeout, sanitizeCount, sanitizeInt, sanitizeTimeout, sanitizeBool, sanitizeString, describeValue, MIN_COMMAND_TIMEOUT_MS } from './limits.gen.mjs'
export {
  globToRegExp,
  normalizeGlob,
  normalizeGlobBranch,
  splitGlobNegation,
  splitTopLevel,
  compileGlobMatcher
} from './glob.gen.mjs'
export { formatToolLog } from './tlog.gen.mjs'
