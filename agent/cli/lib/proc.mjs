/**
 * proc.mjs —— 子进程管理（树式清理）
 *
 * 设计约束（验收 B）：被调度器以 cmd /c、管道、重定向调用时，
 * 超时/被杀不能留下孤儿子进程。实现：
 *  - spawn 时 Windows 用 shell 默认行为；登记每个子进程；
 *  - killTree(pid)：Windows 用 `taskkill /pid <pid> /T /F`（杀整棵树）；
 *    POSIX 用 detached:true 建独立进程组 + process.kill(-pgid)；
 *  - 全局 children 集合 + cleanupAll()：SIGINT/SIGTERM/超时统一走这里。
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const children = new Set()
// M6（monkey6）：单流收集上限 —— 无头调度场景一条 `yes` / 巨量日志命令就能把内存打爆
// （旧实现 stdout/stderr 无上限累积，OOM 风险）。工具层最终只展示 50KB，这里留 4MB 头部。
const MAX_STREAM_BYTES = 4 * 1024 * 1024

/**
 * 构造子进程环境：剥掉凭据，其余原样保留。
 *
 * 为什么必须剥：`run_command` 是模型可直接发起的工具。若全量透传 `process.env`，
 * 提示词注入只需 `node -p process.env` 就能把 CLI 自身的 API key / relay 口令
 * 读进工具输出 → 回灌模型上下文、落 session JSONL、进 --verbose 日志，构成凭据泄漏链。
 *
 * 为什么只剥凭据、不重建白名单：PATH / HOME / LANG / LD_LIBRARY_PATH / 代理变量等
 * 都是子进程正常工作所必需，重建白名单迟早漏掉某个平台变量而让命令莫名失败。
 *
 * 规则（固定名 + 命名模式 + 误伤豁免）不在本文件：与桌面端共用
 * `src/shared/childEnv.ts`（ISSUE #50）。两端各抄一份名单只会修一边漏一边。
 *
 * 分发态（shim / SEA）没有 .ts 解释器，故源码态优先 .ts、分发态回落到 .mjs；
 * **都找不到就抛错** —— 绝不能在规则不可用时悄悄退化成「全量透传」。
 */
// 规则文件位置（从近到远探测）：
//  - 源码态：cli/lib/ → <root>/src/shared/childEnv.ts（向上两级）
//  - 分发态（shim / SEA）：<dist>/cli/lib/ → <dist>/src/shared/childEnv.mjs（向上两级，
//    分发目录与仓库同构：入口与 lib 在 cli/ 下，共享真值在根下 src/shared/）
//  - 兜底：向上三级 <dist>/src/shared/
const HERE = dirname(fileURLToPath(import.meta.url))
const SHARED_CHILD_ENV = [
  join(HERE, '..', '..', 'src', 'shared', 'childEnv.ts'),
  join(HERE, '..', '..', 'src', 'shared', 'childEnv.mjs'),
  join(HERE, '..', 'src', 'shared', 'childEnv.mjs')
].find((p) => existsSync(p))
if (!SHARED_CHILD_ENV) {
  throw new Error('缺失共用模块 src/shared/childEnv：凭据剥离规则不可用，拒绝以透传 env 的方式启动子进程')
}

/**
 * ISSUE #1592：这里原本是顶层 `await import(...)`。顶层 await 会把整张模块图变成
 * 「异步 ESM」——CJS 侧 `require()` 抛 ERR_REQUIRE_ASYNC_MODULE，而 SEA 内的
 * `import()` 只认内置模块（ERR_UNKNOWN_BUILTIN_MODULE），两条路同时堵死，SEA 二进制
 * 永远起不来。现在按文件形态分两路，**都没有顶层 await**：
 *   · .mjs（分发态）→ createRequire 同步加载
 *   · .ts （源码态）→ node:module 的 stripTypeScriptTypes 剥类型后，写一次同目录缓存 .mjs 再 require。
 *     不这么做就得顶层 await import，SEA 立刻回到不可用。
 * 两条路都失败就抛错 —— 绝不静默退化成透传 env。
 */
function childEnvModulePath() {
  if (SHARED_CHILD_ENV.endsWith('.mjs')) return SHARED_CHILD_ENV
  // 源码态：剥类型落一个同目录缓存文件（.cache/ 下，不进版本库；已存在即复用）
  const cacheDir = join(HERE, '..', '..', 'node_modules', '.cache', 'coder176')
  const cachePath = join(cacheDir, 'childEnv.mjs')
  try {
    const { stripTypeScriptTypes } = process.getBuiltinModule('node:module')
    const src = readFileSync(SHARED_CHILD_ENV, 'utf8')
    const js = stripTypeScriptTypes(src, { mode: 'strip' })
    mkdirSync(cacheDir, { recursive: true })
    // 内容变了才写（避免每次启动都动磁盘 mtime）
    if (!existsSync(cachePath) || readFileSync(cachePath, 'utf8') !== js) writeFileSync(cachePath, js, 'utf8')
    return cachePath
  } catch (e) {
    throw new Error(`共用模块 src/shared/childEnv.ts 无法转成可加载的 .mjs：${e?.message || e}`)
  }
}

const buildChildEnv = createRequire(import.meta.url)(childEnvModulePath()).buildChildEnv

/** 子进程环境：剥掉凭据后的 process.env，叠加调用方的业务变量 */
export function childEnv(extra) {
  return buildChildEnv(process.env, extra)
}

/**
 * 在 dir 里跑一条 shell 命令（经 shell，支持管道/重定向/&&）。
 * @returns {{ id: number, promise: Promise<{code:number|null, signal:string|null, stdout:string, stderr:string, timedOut:boolean}> }}
 */
export function runShell(command, dir, timeoutMs = 120000) {
  const isWin = process.platform === 'win32'
  const file = isWin ? 'cmd.exe' : '/bin/sh'
  const args = isWin ? ['/d', '/s', '/c', command] : ['-c', command]
  const child = spawn(file, args, {
    cwd: dir,
    windowsHide: true,
    detached: !isWin, // POSIX：独立进程组，便于整组击杀
    // M6（monkey6）：stdin 用 ignore —— 无头调度语义下没有键盘输入，读 stdin 的命令
    // （cat/more/python 脚本等）旧实现会挂到超时才被杀；ignore 让它们立即拿到 EOF。
    stdio: ['ignore', 'pipe', 'pipe'],
    env: childEnv()
  })
  children.add(child)

  let stdout = ''
  let stderr = ''
  let stdoutTruncated = false
  let stderrTruncated = false
  let timedOut = false
  let timer = null
  const collect = (which) => (d) => {
    const cur = which === 'out' ? stdout : stderr
    if (cur.length >= MAX_STREAM_BYTES) {
      if (which === 'out') stdoutTruncated = true
      else stderrTruncated = true
      return // 超上限后丢弃后续（进程照常跑完，只是不再收集）
    }
    const s = String(d)
    const room = MAX_STREAM_BYTES - cur.length
    const clipped = s.length > room ? s.slice(0, room) : s
    if (s.length > room) {
      if (which === 'out') stdoutTruncated = true
      else stderrTruncated = true
    }
    if (which === 'out') stdout = cur + clipped
    else stderr = cur + clipped
  }
  child.stdout?.on('data', collect('out'))
  child.stderr?.on('data', collect('err'))

  const promise = new Promise((res) => {
    child.on('error', (e) => {
      children.delete(child)
      // R6（monkey6）：spawn 失败（命令不存在等）时也要摘超时定时器 ——
      // 否则定时器持有事件循环引用直至到期，还会对已死 pid 再发一次 killTree。
      if (timer) clearTimeout(timer)
      res({ code: -1, signal: null, stdout, stderr: stderr + String(e?.message || e), timedOut })
    })
    child.on('close', (code, signal) => {
      children.delete(child)
      if (timer) clearTimeout(timer)
      if (stdoutTruncated) stdout += '\n...[truncated：输出超过收集上限 4MB，已截断保留头部]'
      if (stderrTruncated) stderr += '\n...[truncated：输出超过收集上限 4MB，已截断保留头部]'
      res({ code, signal, stdout, stderr, timedOut })
    })
    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        timedOut = true
        killTree(child.pid)
      }, timeoutMs)
    }
  })
  return { pid: child.pid, promise }
}

/** 杀掉一个进程及其整棵子树 */
export function killTree(pid) {
  if (!pid) return
  try {
    if (process.platform === 'win32') {
      // M6（monkey6）：taskkill 进程必须挂 error 监听 —— taskkill 不在 PATH（PATH 损坏/
      // 精简环境）时 spawn 会发 'error' 事件，无监听会变成未捕获异常，恰好在 SIGINT
      // 清理路径上把进程打死。静默忽略即可（进程可能本就已退出）。
      const tk = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
      tk.on('error', () => { /* taskkill 不可用/进程已退出：忽略 */ })
    } else {
      try { process.kill(-pid, 'SIGKILL') } catch { process.kill(pid, 'SIGKILL') }
    }
  } catch {
    /* 进程可能已退出 */
  }
}

/** 清理所有仍在运行的子进程（超时/外部中止/退出前统一调用） */
export function cleanupAll() {
  for (const c of children) {
    try { killTree(c.pid) } catch { /* ignore */ }
  }
  children.clear()
}

/** 是否还有活着的子进程 */
export function hasChildren() {
  return children.size > 0
}
