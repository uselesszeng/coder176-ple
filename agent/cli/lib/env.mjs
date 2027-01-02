/**
 * env.mjs —— 环境事实（ISSUE #104）。
 *
 * 与桌面端 src/main/envProbe.ts 同口径：文案逐字相同，便于对照维护。
 * 差异只在宿主：CLI 没有 Electron、没有渲染层可直接复用结果，
 * 所以这里**自己探一轮**并给一个 1.5s 水位（见 buildSystemPrompt）。
 */
import { execFile } from 'child_process'
import { arch, cpus, release, totalmem, type } from 'os'
import { platform } from 'process'

const isWindows = platform === 'win32'

const PROBE_TTL_MS = 10 * 60 * 1000
const PROBE_TIMEOUT_MS = 800

const PROBES = [
  { id: 'git', bin: 'git', args: ['--version'] },
  { id: 'node', bin: 'node', args: ['--version'] },
  { id: 'python', bin: 'python', args: ['--version'] },
  { id: 'python3', bin: 'python3', args: ['--version'] },
  { id: 'java', bin: 'java', args: ['--version'] },
  { id: 'pwsh', bin: 'pwsh', args: ['--version'] }
]

let cache = null
let inflight = null

function runProbe(p) {
  return new Promise((resolve) => {
    try {
      execFile(
        p.bin,
        p.args,
        // Windows 上 python/java 常是 .cmd 包装器，必须经 shell 才能找到
        { timeout: PROBE_TIMEOUT_MS, windowsHide: true, maxBuffer: 64 * 1024, shell: isWindows },
        (err, stdout, stderr) => {
          if (err && !stdout && !stderr) return resolve(null)
          const out = `${stdout || ''}${stderr || ''}`
            .split(/\r?\n/)
            .map((l) => l.trim())
            .find(Boolean)
          resolve(out ? [p.id, out.slice(0, 80)] : null)
        }
      )
    } catch {
      resolve(null)
    }
  })
}

/**
 * 探测 PATH 上的工具链。
 * 契约：单条 800ms 超时、全部并发、结果缓存 10 分钟、并发共享 inflight、**永不抛错**、
 * 一条都没探到返回 null 且不写缓存。
 */
export async function probeToolchain(force = false) {
  if (!force && cache && Date.now() - cache.at < PROBE_TTL_MS) return cache
  if (!force && inflight) return inflight

  const p = (async () => {
    try {
      const results = await Promise.all(PROBES.map(runProbe))
      const tools = {}
      for (const r of results) if (r) tools[r[0]] = r[1]
      if (!Object.keys(tools).length) return null
      cache = { at: Date.now(), tools }
      return cache
    } catch {
      return null
    } finally {
      inflight = null
    }
  })()
  inflight = p
  return p
}

/** 测试用：清空缓存 */
export function _resetToolchainCache() {
  cache = null
  inflight = null
}

function platformRules() {
  if (isWindows) {
    return (
      'Platform rules (Windows / cmd.exe):\n' +
      '- ALLOWED: dir, type, findstr, copy, move, del, mkdir, echo, set, %VAR% expansion.\n' +
      '- FORBIDDEN: ls, cat, grep, sed, awk, rm, cp, mv, export, single-quoted commands, $(...) substitution.\n' +
      '- Need a POSIX tool? Use the one that ships it: `git grep`, `node -e "..."`, `python -c "..."`.\n' +
      '- If a command fails on platform-specific syntax, REWRITE it with cmd.exe built-ins — do not retry the identical command.'
    )
  }
  return (
    `Platform rules (${platform === 'darwin' ? 'macOS' : 'POSIX'} / sh):\n` +
    '- ALLOWED: ls, cat, grep, sed, awk, find, cp, mv, rm, export, $VAR, $(...) substitution.\n' +
    '- FORBIDDEN: cmd.exe built-ins such as dir, type, findstr, copy, del, and %VAR% expansion.\n' +
    '- If a command fails on platform-specific syntax, REWRITE it in POSIX sh — do not retry the identical command.'
  )
}

/** 与桌面端 envFacts 同字段、同措辞 */
export function envFacts(cwd, toolchain) {
  return {
    cwd: cwd || '(not set)',
    os: `${type()} ${release()}`,
    arch: arch(),
    kernel: `${cpus().length} cpu / ${Math.round(totalmem() / 1024 ** 3)}GB RAM`,
    shell: isWindows ? 'cmd.exe' : '/bin/sh',
    shellArg: isWindows ? '/c' : '-c',
    pathSep: isWindows ? '\\ (backslash)' : '/ (forward slash)',
    rules: platformRules(),
    node: process.versions.node || 'unknown',
    tools: (toolchain && toolchain.tools) || {}
  }
}

/** 把事实渲染成提示词段（与桌面端 environmentSection 逐字一致） */
export function environmentSection(f) {
  const tools = Object.keys(f.tools).length
    ? Object.entries(f.tools).map(([k, v]) => `${k} (${v})`).join(', ')
    : 'none detected yet'
  return (
    '# ENVIRONMENT (facts about the machine you are running on — trust these over your priors)\n' +
    `- OS: ${f.os} [${f.arch}] ${f.kernel}\n` +
    `- run_command shell: ${f.shell} (${f.shellArg} <command>) — every command is executed by this shell\n` +
    `- Path separator: ${f.pathSep}\n` +
    `- Chaining / piping: ${isWindows ? '&& and || work; use `|` freely (cmd.exe pipes)' : '&&, ||, ;, | all work'}\n` +
    `- Node: ${f.node}\n` +
    `- Working directory: ${f.cwd}\n` +
    `- Toolchain on PATH: ${tools}\n` +
    f.rules
  )
}
