/**
 * session.mjs —— 会话记录（JSONL）与续跑
 *
 * 目录：<configHome>/sessions/<sessionId>.jsonl（可用 CODER176_SESSIONS_DIR 覆盖）。
 * 多实例并行安全：sessionId 含时间戳+pid+随机数，文件只做追加写，无跨进程共享状态。
 *
 * JSONL 行格式（type 区分）：
 *   {"type":"meta","sessionId","model","provider","cwd","startedAt"}
 *   {"type":"message","role":"user|assistant|tool","content", ...}
 *   {"type":"tool","name","args","result","ms"}
 *   {"type":"usage","input","output","cached"}
 *   {"type":"final","status","durationMs","toolCalls","files"}
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { configHome } from './config.mjs'

export function sessionsDir() {
  const env = String(process.env.CODER176_SESSIONS_DIR || process.env.C176CODER_SESSIONS_DIR || '').trim()
  const dir = env || join(configHome(), 'sessions')
  // M6（monkey6）：目录创建失败（env 指向一个已存在的文件、权限不足等）不能把整个
  // 会话链路炸掉 —— 旧实现 mkdirSync 抛 EEXIST/EACCES，loadSession 会以未结构化异常
  // 上抛（入口按退出码 1 收场而不是 2，且带完整堆栈）。这里降级：返回目录路径，
  // 后续写入由 Session.append 的静默兜底、读取由 existsSync/readFileSync 的结构化错误承担。
  try {
    mkdirSync(dir, { recursive: true })
  } catch { /* 目录不可用：写入静默失败、读取走「找不到会话」结构化错误 */ }
  return dir
}

/** API 认识的 chat message role 白名单（回灌前必须过滤，否则脏 role 会让 resume 永久 400） */
export const VALID_ROLES = new Set(['system', 'user', 'assistant', 'tool'])

/** 生成全局唯一 sessionId（多实例并行不碰撞） */
export function newSessionId() {
  return `${Date.now().toString(36)}-${process.pid.toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

export class Session {
  constructor(id, meta) {
    this.id = id
    this.path = join(sessionsDir(), `${id}.jsonl`)
    this.messages = [] // 供 resume 重建上下文
    if (!existsSync(this.path)) {
      this.append({ type: 'meta', ...meta })
    }
  }

  /** 追加一行（追加写 + 异常吞掉：日志失败不能拖死任务） */
  append(obj) {
    try {
      appendFileSync(this.path, JSON.stringify(obj) + '\n')
    } catch {
      /* 磁盘满等场景：静默 */
    }
  }

  message(m) {
    this.messages.push(m)
    this.append({ type: 'message', ...m })
  }

  tool(name, args, result, ms) {
    this.append({ type: 'tool', name, args, result: String(result || '').slice(0, 4000), ms })
  }

  usage(u) {
    this.append({ type: 'usage', ...u })
  }

  final(extra) {
    this.append({ type: 'final', ...extra })
  }
}

/**
 * ISSUE #26：把会话历史修复成「OpenAI 兼容端点一定收」的合法序列。
 *
 * 读取侧（loadSession）只挡得住单条自证非法的行（非法 role、tool 行缺 id），
 * 挡不住「跨行配对坏掉」这一类：assistant 声明了 tool_calls 却没有对应的 tool 响应、
 * tool 行的 tool_call_id 无主、tool_call 缺 id/空 id、空 assistant。这些回灌即 400，
 * 且 classifyHttp(400) 会把它说成「模型名不存在」—— 用户永远改不好。
 *
 * 规则（顺序即依赖）：
 *   ① 非法 role 丢弃；② tool_call 缺 id/空 id 补 id；③ 未响应的 tool_call 剔除；
 *   ④ 孤儿 tool 行丢弃；⑤ 空 assistant 丢弃；⑥ 重复 id 去重（声明与响应都只留首份）。
 *
 * 两处硬约束：
 *   - **幂等**：补的 id 全局自增、与位置无关。若把位置编进 id，修完后消息被丢、位置漂移，
 *     二次修复 id 全变 → 原本配好对的 tool 行变孤儿 → 合法数据反被吃掉。
 *   - **零损失**：合法多轮工具会话过一遍必须原样返回（含 content 缺省补 ''）。
 *   - 只在内存里修，JSONL/DB 一个字节都不动 —— 脏数据留痕便于回溯来源。
 */
export function repairHistory(messages) {
  if (!Array.isArray(messages)) return []
  let seq = 0
  const nextId = () => `call_repair_${seq++}`

  // 第一遍：归一与定 id —— 只留白名单 role；tool_calls 收敛成 {id, type, function}。
  // 函数名/参数缺失的 call 修不了（上游会因 function.name 为空再 400），整条 call 丢。
  const rows = []
  for (const m of messages) {
    if (!m || typeof m !== 'object' || !VALID_ROLES.has(m.role)) continue
    const content = typeof m.content === 'string' ? m.content : m.content == null ? '' : String(m.content)
    const row = { role: m.role, content }
    if (m.role === 'assistant' && Array.isArray(m.tool_calls) && m.tool_calls.length) {
      const calls = []
      for (const c of m.tool_calls) {
        if (!c || typeof c !== 'object') continue
        const fn = c.function && typeof c.function === 'object' ? c.function : {}
        const name = typeof fn.name === 'string' ? fn.name.trim() : ''
        if (!name) continue
        const args = typeof fn.arguments === 'string' ? fn.arguments : JSON.stringify(fn.arguments ?? {})
        const id = typeof c.id === 'string' && c.id.trim() ? c.id : nextId()
        // tool_calls[].type 的 OpenAI 协议唯一合法枚举是 'function'（不是 'tool_call'）。
        // 跨轮回灌（交互第二轮 / --resume）一旦带上历史 tool_calls，严格校验的 provider
        // （如实测讯飞 spark-x2.6）会整单拒绝：HTTP 400 code 10005 invalid request——
        // 单轮任务不受影响（轮内回灌用原始对象），故此前未暴露。
        calls.push({ id, type: 'function', function: { name, arguments: args } })
      }
      if (calls.length) row.tool_calls = calls
    }
    if (m.role === 'tool' && typeof m.tool_call_id === 'string' && m.tool_call_id.trim()) {
      row.tool_call_id = m.tool_call_id
    }
    rows.push(row)
  }

  // 第二遍：配对 —— claimed 记「谁声明了这个 id，以及有没有人响应」。
  // 重复声明（同一 id 出现在多条 assistant 里）与重复响应（同一 id 有多条 tool 行）
  // 都只留第一份：多出来的会让上游报 duplicate / 序列错乱。
  const claimed = new Map()
  const answered = new Set()
  for (const row of rows) {
    if (row.role === 'assistant') {
      for (const c of row.tool_calls || []) {
        if (claimed.has(c.id)) c.__dup = true
        else claimed.set(c.id, { call: c, answered: false })
      }
    } else if (row.role === 'tool') {
      if (!claimed.has(row.tool_call_id) || answered.has(row.tool_call_id)) row.__drop = true
      else {
        answered.add(row.tool_call_id)
        claimed.get(row.tool_call_id).answered = true
      }
    }
  }

  // 第三遍：重建 —— 无人响应的声明、重复声明、孤儿/重复 tool 行一律丢；
  // assistant 的 calls 被清空且正文也空 → 整条丢（空 assistant 上游一样不认）。
  const out = []
  for (const row of rows) {
    if (row.__drop) continue
    if (row.role === 'tool') {
      out.push({ role: 'tool', content: row.content, tool_call_id: row.tool_call_id })
      continue
    }
    if (row.role === 'assistant' && row.tool_calls) {
      const kept = row.tool_calls.filter((c) => !c.__dup && claimed.get(c.id)?.answered)
      if (kept.length) out.push({ role: 'assistant', content: row.content, tool_calls: kept })
      else if (row.content) out.push({ role: 'assistant', content: row.content })
      continue
    }
    if (row.role === 'assistant' && !row.content) continue
    out.push(row)
  }
  return out
}

/**
 * 读取一个已有会话（--resume）：返回 { session, messages }，
 * messages 为可回灌 API 的 [{role, content, tool_calls?, tool_call_id?}] 列表。
 * 找不到/为空返回 { error }。
 */
export function loadSession(id) {
  // R6（monkey6）：resume id 形态守卫 —— 此前 id 直接拼进路径，「--resume ../../x」这类
  // 值能读到 sessions 目录之外的 .jsonl（本地攻击面；合法 id 由 newSessionId 生成，恒为
  // 字母数字与 -，故白名单不会误伤正常会话）。
  const sid = String(id == null ? '' : id).trim()
  if (!sid || !/^[\w.-]{1,128}$/.test(sid) || sid.startsWith('.')) {
    return { error: `会话 ID 形态非法：「${String(id ?? '').slice(0, 64)}」。请传入 coder176 会话列表中的 ID（字母数字与 - 组成）。` }
  }
  const p = join(sessionsDir(), `${sid}.jsonl`)
  if (!existsSync(p)) return { error: `找不到会话「${id}」：请确认 sessions 目录（${sessionsDir()}）下的会话 ID 是否正确` }
  const messages = []
  let meta = null
  try {
    const lines = readFileSync(p, 'utf8').split('\n').filter(Boolean)
    for (const line of lines) {
      let ev
      try { ev = JSON.parse(line) } catch { continue }
      if (!ev || typeof ev !== 'object') continue // R6：'null' 行此前会在此抛 TypeError
      if (ev.type === 'meta') meta = ev
      else if (ev.type === 'message') {
        // R2（monkey R2 修复）：role 白名单。此前只挡「非对象」行，{"type":"message","role":42}
        // 是合法对象 → 原样 push 成 {role:42} → runAgent 回灌 API → 400。
        // OpenAI 兼容端点对非法 role 一律 400，而 classifyHttp(400) 归类为 exit 2
        // 「模型名不存在」——用户按提示去改模型名永远改不好：脏行是追加写的，永久存在。
        // 一条脏行 = 该会话彻底不可 resume。这里直接丢弃，不投毒。
        if (!VALID_ROLES.has(ev.role)) continue
        // R2（refill 追加）：`tool` 消息必须带 tool_call_id —— OpenAI 兼容端点对
        // 「role:tool 但没有 tool_call_id」直接 400（实测报错 Missing required parameter:
        // 'messages[1].tool_call_id'）。会话里只要有一条缺 id 的 tool 行，resume 就
        // 永久 400，且 classifyHttp(400) 会把它说成「模型名不存在」，排障方向全错。
        // 与 role 白名单同源的「脏行毒化」问题，一并挡掉。
        if (ev.role === 'tool' && typeof ev.tool_call_id !== 'string') continue
        messages.push({ role: ev.role, content: ev.content, ...(ev.role === 'assistant' && ev.tool_calls ? { tool_calls: ev.tool_calls } : {}), ...(ev.role === 'tool' && ev.tool_call_id ? { tool_call_id: ev.tool_call_id } : {}) })
      }
    }
  } catch (e) {
    return { error: `会话文件读取失败：${e?.message || e}` }
  }
  if (!meta) return { error: `会话「${id}」缺少 meta 行，无法续跑` }
  const session = new Session(sid, meta) // 用守卫后的 sid（trim 过），文件已存在，不重写 meta
  // ISSUE #26：逐条挡只能挡自证非法的行，跨行的配对坏数据（未响应 tool_calls / 孤儿 tool 行 /
  // 空 assistant / 重复 id）挡不住。返回前统一修成合法序列（幂等，合法历史零损失）。
  return { session, messages: repairHistory(messages), meta }
}
