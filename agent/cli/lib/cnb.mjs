/**
 * cnb.mjs —— CNB 云原生模型预设（纯函数,CLI / 云启动脚本共用）
 *
 * 与 src/shared/cnb.ts 同口径的 JS 镜像（TS 供渲染层/主进程,本文件供 node 直跑的
 * cli/lib/config.mjs 与 cloud/preset-cnb-model.mjs —— 两侧不能互相 import,
 * 行为一致性由 src/shared/cnb.test.ts 的 parity 用例锁死）。
 *
 * 端点：`${CNB_API_ENDPOINT:-https://api.cnb.cool}/${CNB_REPO_SLUG}/-/ai-ide/v2`
 * （OpenAI 兼容,仅流式）；鉴权 Bearer CNB_TOKEN；默认模型 deepseek-v4-flash
 * （DeepSeek-V4.1-Flash,1M 上下文 / 128K 输出 / 图片输入）。
 * 红线：baseURL 动态推导不写死；CNB_TOKEN 不入仓库、不打日志。
 *
 * 【多模型预置 · ISSUE #2156】预置清单 `CNB_MODEL_PRESETS`：第 0 条恒为默认条目
 * （保持既有行为与「置顶 = 新会话默认」口径）,其后为扩展条目。
 * 【#2173】清单扩充到官方 NPC 清单里的模型（逐个 id 的出处见 CNB_MODEL_PRESETS 注释;
 * 核不到官方出处的一律不加）。
 * 【#2187】清单接入官方 12 个 id（含旗舰档 hy4）;默认条目换成官方清单里的
 * `hy4.1-flash`（entryId 复用 `cnb-hy4-flash`,存量条目原地刷新）。原默认
 * `deepseek-v4-flash` 不在官方清单,降级为**存量兼容条目**（不再是默认,仍刷新令牌）。
 * 【#2187 DS 去重】Owner 拍板保留 `cnb-deepseek-v4-flash` / `deepseek-v4-flash`
 * （账号下实测可用），移除预置 `cnb-deepseek-v4-1-flash`；存量旧条目与旧会话 entryId 由
 * `upsertCnbModel` / `migrateCnbConversationModel` 迁移（见 CNB_SUPERSEDED_ENTRIES）。
 */

export const CNB_DEFAULT_API_ENDPOINT = 'https://api.cnb.cool'
/**
 * 默认条目（#2187：默认模型换成官方清单里的 hy4.1-flash）。
 *
 * entryId 复用 `cnb-hy4-flash`（#2173 起该 entryId 已对应 hy4.1-flash）→ 存量条目
 * **原地刷新**,不留孤儿条目；models.json 第 0 条、settings.json 全局兜底 model、
 * CLI 默认模型（cli/lib/config.mjs）全部跟随这两个常量。
 */
export const CNB_MODEL_ID = 'hy4.1-flash'
export const CNB_ENTRY_ID = 'cnb-hy4-flash'
export const CNB_PRESET_NAME_ZH = 'CNB Hy4.1-Flash'
export const CNB_PRESET_NAME_EN = 'CNB Hy4.1-Flash'

/**
 * 保留条目：deepseek-v4-flash **不在官方清单**（roles 里只有被注释掉的
 * `deepseek-v4-flash-vision-exp`），但 #2187 DS 去重时 Owner 拍板保留它
 * （账号下实测可用），继续被 upsert 刷新（令牌轮换 / baseURL）；它**不再是默认**。
 */
export const CNB_LEGACY_DEEPSEEK_MODEL_ID = 'deepseek-v4-flash'
export const CNB_LEGACY_DEEPSEEK_ENTRY_ID = 'cnb-deepseek-v4-flash'
export const CNB_LEGACY_DEEPSEEK_PRESET_NAME_ZH = 'CNB DeepSeek-V4.1-Flash'
export const CNB_LEGACY_DEEPSEEK_PRESET_NAME_EN = 'CNB DeepSeek-V4.1-Flash'

/**
 * 已知被取代的 CNB 预置条目（#2187 DS 去重）。
 * Owner 拍板：保留 entryId `cnb-deepseek-v4-flash` / model `deepseek-v4-flash`
 * （账号下实测可用），移除预置 `cnb-deepseek-v4-1-flash`。
 * - `upsertCnbModel`：把存量被取代条目从模型表移除，并把用户自定义 name 合并到保留条目；
 * - `migrateCnbConversationModel`：把会话里存过的旧 entryId 迁到保留 entryId。
 */
export const CNB_SUPERSEDED_ENTRIES = [
  {
    entryId: 'cnb-deepseek-v4-1-flash',
    presetName: 'CNB deepseek-v4.1-flash',
    replacedBy: CNB_LEGACY_DEEPSEEK_ENTRY_ID
  }
]
export const CNB_MAX_INPUT_TOKENS = 1000000
export const CNB_MAX_OUTPUT_TOKENS = 131072
export const CNB_TOKEN_ENV = 'CNB_TOKEN'

/**
 * Hy4 Flash 扩展条目（ISSUE #2156；#2173 起 model id 换成官方清单里的 hy4.1-flash）。
 *
 * model id 出处（**未编造**,2026-12-26 复核）：CNB 官方 NPC 仓库 npc/CodeBuddy 与
 * npc/WorkBuddyCode 的 README「## 支持模型」段 + .cnb/settings.yml 的 roles 列表,
 * 两仓四处均逐字列出 `hy4.1-flash`；`hy4-flash` 已从这两个清单消失
 * （仅 npc/open-code、npc/Ardot 仍留旧 id）。
 *
 * entryId 保持 `cnb-hy4-flash` 不变：upsert 按 entryId 命中存量条目并刷新 model 字段,
 * 换 entryId 会在用户 models.json 里留下指向已下线 id 的孤儿条目。
 *
 * 能力口径（官方模型卡 ai-models/tencent/Hy4.1-flash）：
 * - Context Length = 1M (1,048,576 tokens) → maxInputTokens 用官方值;
 * - pipeline_tag: image-text-to-text + Vision Encoder → vision: true;
 * - **未给输出上限** → maxOutputTokens 沿用 CNB 渠道口径 131072（不凭空编数字）。
 *
 * 【#2187】这组常量现在是**默认条目**的同值别名（历史命名保留,便于既有引用继续工作）。
 */
export const CNB_HY4_FLASH_MODEL_ID = 'hy4.1-flash'
export const CNB_HY4_FLASH_ENTRY_ID = 'cnb-hy4-flash'
export const CNB_HY4_FLASH_PRESET_NAME_ZH = 'CNB Hy4.1-Flash'
export const CNB_HY4_FLASH_PRESET_NAME_EN = 'CNB Hy4.1-Flash'

/**
 * 预置清单（顺序即 models.json 里的相对顺序,第 0 条 = 新会话默认）。
 * 预算/能力字段：官方模型卡给了就用官方值,没给就沿用 CNB 渠道口径
 * （见 CNB_MAX_INPUT_TOKENS / CNB_MAX_OUTPUT_TOKENS 注释与各条目出处注释）。
 *
 * 【id 出处（2026-12-26 复核,未编造）】CNB 官方 NPC 仓库 npc/CodeBuddy 与
 * npc/WorkBuddyCode 的 README「## 支持模型」段 + .cnb/settings.yml 的 roles 列表
 * （两仓四处逐字一致）。核不到官方出处的 id 一律不加 —— 例如 Owner 点名的
 * `minimax-m3.1-flash` 在这两个清单、ai-models 组织与公开仓搜索里都没有,故未加入。
 *
 * 【显示名】新增条目一律用 `CNB <model id>`：官方清单只给 id,没有可核实的显示名,
 * 直接把 id 亮给用户最诚实（发出去的就是这个 id）。存量两条沿用原显示名不变。
 *
 * 【#2187 全量接入】官方清单共 12 个 id；按 Owner 2026-12-28 DS 去重决定移除
 * `deepseek-v4.1-flash` 预置（保留其旧 entryId → `deepseek-v4-flash` 的迁移映射），
 * 其余 11 个官方 id 仍接入（**含贵的/旗舰档**,如 `hy4`），另保留存量条目 `deepseek-v4-flash`。
 *
 * 【可用性风险（#2187,必须如实）】官方 NPC README 与 .cnb/settings.yml **均未提供**
 * 计费 / 额度 / 权限说明（已核）。因此：
 * - 本清单全部条目「**已接入但未实测可用性**」；
 * - 非 flash 档（`hy4` 旗舰 / `qwen4-max` / `minimax-m4` / `glm-5.4` / `step-5` /
 *   `mimo-v2.6-pro` 等）**可能受额度或权限限制**；
 * - **不得声称已验证可用**。
 *
 * 本文件与 src/shared/cnb.ts 是同口径镜像（两侧不互相 import,parity 单测锁死）。
 */
export const CNB_MODEL_PRESETS = [
  {
    // 第 0 条 = 默认条目（#2187：hy4.1-flash）。官方模型卡 Context Length = 1M (1,048,576 tokens)
    entryId: CNB_ENTRY_ID,
    model: CNB_MODEL_ID,
    name: CNB_PRESET_NAME_ZH,
    maxInputTokens: 1048576
  },
  {
    // #2187：旗舰档（贵的模型）。官方模型卡 ai-models/tencent/Hy4：
    // Context Length = 1M (1,048,576 tokens)；Activated Parameters per Token = Text 49B + Vision 1.23B。
    // **已接入但未实测可用性,可能受额度/权限限制**（官方未给计费/额度说明）。
    entryId: 'cnb-hy4',
    model: 'hy4',
    name: 'CNB hy4',
    maxInputTokens: 1048576
  },
  {
    // #2187 DS 去重：Owner 拍板保留（账号下实测可用）；预置 cnb-deepseek-v4-1-flash 已移除，
    // 旧条目由 upsertCnbModel 合并自定义 name 后移除（见 CNB_SUPERSEDED_ENTRIES）
    entryId: CNB_LEGACY_DEEPSEEK_ENTRY_ID,
    model: CNB_LEGACY_DEEPSEEK_MODEL_ID,
    name: CNB_LEGACY_DEEPSEEK_PRESET_NAME_ZH
  },
  { entryId: 'cnb-qwen4-max', model: 'qwen4-max', name: 'CNB qwen4-max' },
  { entryId: 'cnb-minimax-m4', model: 'minimax-m4', name: 'CNB minimax-m4' },
  { entryId: 'cnb-glm-5-4', model: 'glm-5.4', name: 'CNB glm-5.4' },
  { entryId: 'cnb-glm-5-3-flash', model: 'glm-5.3-flash', name: 'CNB glm-5.3-flash' },
  { entryId: 'cnb-glm-5-3-flashx', model: 'glm-5.3-flashx', name: 'CNB glm-5.3-flashx' },
  { entryId: 'cnb-space-bunny', model: 'space-bunny', name: 'CNB space-bunny' },
  { entryId: 'cnb-step-5', model: 'step-5', name: 'CNB step-5' },
  { entryId: 'cnb-mimo-v2-6-pro', model: 'mimo-v2.6-pro', name: 'CNB mimo-v2.6-pro' },
  { entryId: 'cnb-kimi-k3-2-flash', model: 'kimi-k3.2-flash', name: 'CNB kimi-k3.2-flash' }
]

const trimmed = (v) => String(v ?? '').trim()

/** 是否处于 CNB 云原生环境：slug 与 token 齐备（endpoint 可缺省） */
export function isCnbEnv(env) {
  return !!trimmed(env?.CNB_REPO_SLUG) && !!trimmed(env?.CNB_TOKEN)
}

/** 动态推导 baseURL；缺 slug → ''（调用方降级） */
export function cnbBaseURL(env) {
  const slug = trimmed(env?.CNB_REPO_SLUG).replace(/^\/+|\/+$/g, '')
  if (!slug) return ''
  const endpoint = (trimmed(env?.CNB_API_ENDPOINT) || CNB_DEFAULT_API_ENDPOINT).replace(/\/+$/, '')
  return `${endpoint}/${slug}/-/ai-ide/v2`
}

/** 预填草稿（同 magpiePresetFill 语义）；缺 slug → null */
export function cnbPresetFill(draft, env, defaultName) {
  const baseURL = cnbBaseURL(env)
  if (!baseURL) return null
  const name = trimmed(draft?.name)
  const apiKey = trimmed(draft?.apiKey)
  const model = trimmed(draft?.model)
  return {
    name: name || defaultName,
    baseURL,
    apiKey: apiKey || trimmed(env?.CNB_TOKEN),
    model: model || CNB_MODEL_ID
  }
}

/**
 * 由 env 构造全部 CNB 预置条目（顺序同 CNB_MODEL_PRESETS）；非 CNB 环境 → 空数组。
 * 所有条目共用同一 baseURL / apiKey,只有 id / name / model 不同。
 */
export function cnbModelEntries(env) {
  if (!isCnbEnv(env)) return []
  const baseURL = cnbBaseURL(env)
  if (!baseURL) return []
  const apiKey = trimmed(env?.CNB_TOKEN)
  return CNB_MODEL_PRESETS.map((p) => ({
    id: p.entryId,
    name: p.name,
    baseURL,
    apiKey,
    model: p.model,
    // 官方模型卡给了就用官方值,没给就沿用 CNB 渠道口径（不凭空编数字）
    maxInputTokens: p.maxInputTokens ?? CNB_MAX_INPUT_TOKENS,
    maxOutputTokens: p.maxOutputTokens ?? CNB_MAX_OUTPUT_TOKENS,
    vision: p.vision ?? true
  }))
}

/** 默认（首条）CNB 模型条目；非 CNB 环境 → null。既有调用方口径不变 */
export function cnbModelEntry(env) {
  return cnbModelEntries(env)[0] ?? null
}

/**
 * 会话模型引用迁移（#2187 DS 去重）：conv.model 存的是 entryId；
 * 已知被取代的 entryId → 保留条目 entryId；其它值原样返回。
 */
export function migrateCnbConversationModel(modelId) {
  const superseded = CNB_SUPERSEDED_ENTRIES.find((s) => s.entryId === modelId)
  return superseded ? superseded.replacedBy : modelId
}

/**
 * upsert 全部 CNB 条目并置顶（models[0] = 新会话默认）；纯函数,不修改入参。
 * - 已有同 id 条目：刷新 baseURL/apiKey/model（临时令牌每次启动轮换）,保留用户改过的 name；
 * - 已知被取代的条目（CNB_SUPERSEDED_ENTRIES）：从表中移除；用户自定义 name 合并到保留条目
 *   （保留条目的自定义 name 优先；其次被取代条目的自定义 name；再次保留条目存量 name）；
 * - CNB 块内部顺序恒等于 CNB_MODEL_PRESETS；
 * - 其它模型条目原样保留、相对顺序不变；
 * - 非 CNB 环境：原表返回,changed=false（缺 env 降级,不动用户配置）。
 */
export function upsertCnbModel(models, env) {
  const entries = cnbModelEntries(env)
  const list = Array.isArray(models) ? models : []
  if (!entries.length) return { models: list, changed: false }
  const ids = new Set(entries.map((e) => e.id))
  const supersededIds = new Set(CNB_SUPERSEDED_ENTRIES.map((s) => s.entryId))
  const rest = list.filter((m) => !ids.has(m?.id) && !supersededIds.has(m?.id))
  let changed = list.some((m) => supersededIds.has(m?.id))
  const block = entries.map((entry, i) => {
    const prevIdx = list.findIndex((m) => m?.id === entry.id)
    const prev = prevIdx >= 0 ? list[prevIdx] : undefined
    const prevName = trimmed(prev?.name)
    const prevCustomName = prevName && prevName !== entry.name ? prevName : ''
    let supersededCustomName = ''
    for (const s of CNB_SUPERSEDED_ENTRIES) {
      if (s.replacedBy !== entry.id) continue
      const old = list.find((m) => m?.id === s.entryId)
      const oldName = trimmed(old?.name)
      if (oldName && oldName !== s.presetName) {
        supersededCustomName = oldName
        break
      }
    }
    const next = { ...entry, name: prevCustomName || supersededCustomName || prevName || entry.name }
    // 判定口径与多条目之前完全一致（位置 + baseURL/apiKey/model/name）,预算字段不参与,
    // 避免顺手改变既有 changed 语义（audit ADV-C1 另议）。
    if (
      prevIdx !== i ||
      prev?.baseURL !== next.baseURL ||
      prev?.apiKey !== next.apiKey ||
      prev?.model !== next.model ||
      prev?.name !== next.name
    ) {
      changed = true
    }
    return next
  })
  return { models: [...block, ...rest], changed }
}

/**
 * patch electron-store 的 models.json 内容（{models:[...]}）。
 * 毒条目（null/非对象）过滤口径与 ipc/models.ts 一致；非法 JSON 由调用方兜底。
 * 返回 {json, changed}；非 CNB 环境原样返回。
 */
export function patchModelsJson(raw, env) {
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const models = Array.isArray(obj.models) ? obj.models.filter((m) => !!m && typeof m === 'object' && !Array.isArray(m)) : []
  const r = upsertCnbModel(models, env)
  if (!r.changed) return { json: obj, changed: false }
  return { json: { ...obj, models: r.models }, changed: true }
}

/**
 * patch settings.json：全局兜底端点/模型/Key 指向 CNB（渲染层新会话取 models[0],
 * 这里保证「无模型条目」回退分支也落在 CNB 渠道）。workspace 只在空白时填,
 * 不覆盖用户已选工作目录。非 CNB 环境原样返回。
 */
export function patchSettingsJson(raw, env, workspace) {
  if (!isCnbEnv(env)) return { json: raw && typeof raw === 'object' ? raw : {}, changed: false }
  const obj = raw && typeof raw === 'object' ? raw : {}
  const baseURL = cnbBaseURL(env)
  const next = {
    ...obj,
    provider: 'custom',
    baseURL,
    model: CNB_MODEL_ID,
    apiKey: trimmed(env?.CNB_TOKEN)
  }
  const ws = trimmed(workspace)
  if (ws && !trimmed(obj.workspace)) next.workspace = ws
  const changed =
    obj.provider !== next.provider ||
    obj.baseURL !== next.baseURL ||
    obj.model !== next.model ||
    obj.apiKey !== next.apiKey ||
    obj.workspace !== next.workspace
  return { json: next, changed }
}
