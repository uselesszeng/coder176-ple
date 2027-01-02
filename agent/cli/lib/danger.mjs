/**
 * danger.mjs —— CLI 端的危险命令入口（薄适配层，#802）
 *
 * 这里曾经是第 4 份危险判定真值源：10 条公共/平台正则 + 5 条 UNIX 组正则 +
 * 整套 normalizeDangerText 逐字手抄一遍，只为了产出「为什么危险」这段文案。
 * 后果是 toolcore 加规则时 CLI 判定跟着变、成因文案却仍是旧的（#800 的 umount 即此）。
 *
 * 现在规则、归一、归因都在 src/shared/toolcore/danger.ts 一处。
 * 本文件只把 toolcore 的 `platform: 'win32' | 'unix'` 参数适配成 CLI 既有的 `isWin?: boolean`，
 * 免得 3 个既有 CLI 测试与 `tools.mjs` 的调用面跟着改。
 */
import {
  isDangerous as coreIsDangerous,
  dangerReason as coreDangerReason,
  isDangerousUnix,
  normalizeDangerText
} from '../../src/shared/toolcore/danger.gen.mjs'

export {
  isDangerousUnix,
  normalizeDangerText,
  DANGER_NORMALIZE_MAX,
  DANGER_PATTERN_COMMON,
  DANGER_PATTERN_GIT,
  DANGER_PATTERN_GIT_CLEAN,
  DANGER_PATTERN_INSTALL,
  DANGER_PATTERN_WINDOWS
} from '../../src/shared/toolcore/danger.gen.mjs'

function toPlatform(isWin) {
  if (isWin === undefined) return process.platform === 'win32' ? 'win32' : 'unix'
  return isWin ? 'win32' : 'unix'
}

/** 危险判定。`isWin` 可显式指定（不传则取当前平台）。 */
export function isDangerous(cmd, isWin) {
  return coreIsDangerous(cmd, toPlatform(isWin))
}

/** 命中了哪一组规则 —— 用于回执里告知模型「为什么被拒」。 */
export function dangerReason(cmd, isWin) {
  return coreDangerReason(cmd, toPlatform(isWin))
}
