/**
 * doctor —— 环境体检（面向小白：把"适不适合跑 / 缺什么 / 怎么补"一次说清）。
 *
 * 设计要点：
 * - **纯只读**：只采集信息与给建议，绝不自动改系统。
 * - **可执行建议**：每条缺失都给出可直接复制的安装命令，而不是"请安装 xx"。
 * - 与 `coder176 update` 同样支持 AVX2 判定口径（老 CPU 必须用 baseline 变体），
 *   避免用户装了却跑不起来却不知原因。
 */
import { arch, platform, totalmem, freemem, cpus, release, type as osType } from 'node:os'
import { existsSync, readFileSync, statfsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

/** 是否支持 AVX2（x64 专有；读不到按支持处理避免误降级） */
export function hasAVX2() {
  if (platform() !== 'linux' || arch() !== 'x64') return true
  try {
    return /\bavx2\b/i.test(readFileSync('/proc/cpuinfo', 'utf8'))
  } catch {
    return true
  }
}

/** 读发行版信息（Debian/Ubuntu/Arch…） */
export function detectDistro() {
  try {
    const map = { debian: 'Debian', ubuntu: 'Ubuntu', arch: 'Arch Linux', fedora: 'Fedora', centos: 'CentOS', 'rocky': 'Rocky Linux' }
    const id = readFileSync('/etc/os-release', 'utf8')
    const name = /PRETTY_NAME="?([^"\n]+)/.exec(id)?.[1] || /NAME="?([^"\n]+)/.exec(id)?.[1] || ''
    const idLower = /ID=([a-z]+)/.exec(id)?.[1] || ''
    const version = /VERSION_ID="?([^"\n]+)/.exec(id)?.[1] || ''
    return { name: name.trim(), id: idLower, version, family: map[idLower] || name.trim() || '未知' }
  } catch {
    // #2196：Windows / macOS 没有 /etc/os-release，会落到这里。原实现直接返回「未知」，
    // doctor 的「操作系统」一行就显示未知；改用 os.type() / os.release() 兜底（两者早已 import）。
    const t = osType()
    return { name: t, id: '', version: release(), family: t }
  }
}

/** 探测 glibc 版本（musl 的 Alpine 不适用预编译包） */
export function detectGlibc() {
  if (platform() !== 'linux') return { ok: true, version: '', note: '非 Linux' }
  try {
    const out = execFileSync('ldd', ['--version'], { encoding: 'utf8', timeout: 5000 })
    const m = /(\d+)\.(\d+)/.exec(out)
    return { ok: true, version: m ? `${m[1]}.${m[2]}` : '', note: out.split('\n')[0] }
  } catch {
    // musl 环境没有 ldd --version（会报 not found）
    const isMusl = existsSync('/etc/alpine-release')
    return { ok: !isMusl, version: '', note: isMusl ? 'musl（Alpine）—— 预编译包不适用，需自行用 Node 运行' : '无法检测 ldd' }
  }
}

/** 检查外部命令是否存在（只查 PATH，不执行） */
export function whichAll(cmds) {
  const found = {}
  for (const c of cmds) {
    // M6（monkey6）：命令名以位置参数传给 sh，而不是拼接进 shell 字符串 ——
    // 旧写法 `command -v ${c}` 对含 shell 元字符的名字（如 `a;touch x`）存在命令注入。
    try {
      execFileSync('sh', ['-c', 'command -v "$1"', 'sh', String(c)], { stdio: 'ignore', timeout: 3000 })
      found[c] = true
    } catch {
      found[c] = false
    }
  }
  return found
}

/** 磁盘可用空间（字节）。取不到返回 0 */
export function diskFree(path = process.cwd()) {
  try {
    const s = statfsSync(path)
    // Node 18.15+ 才有 statfs
    return s.bavail * s.bsize
  } catch {
    return 0
  }
}

const fmtMB = (b) => `${(b / 1024 / 1024).toFixed(0)} MB`
const fmtGB = (b) => `${(b / 1024 / 1024 / 1024).toFixed(1)} GB`

/**
 * 完整体检。
 * @returns {{ok:boolean, lines:string[], problems:string[], installCmds:string[]}}
 */
export function doctor() {
  const p = platform()
  const a = arch()
  const distro = detectDistro()
  const glibc = detectGlibc()
  const avx2 = hasAVX2()
  const total = totalmem()
  const free = freemem()
  const c = cpus() || []
  const disk = diskFree()
  // P3-5（R5）：不再探测 build-essential —— 它是 Debian/Ubuntu 的**元包**而非命令，
  // `command -v build-essential` 在已装好的机器上也永远失败（永远误报缺件）。
  // 改查 gcc / make（构建工具链的实际命令，任一存在即视为有构建工具链）。
  const toolProbe = whichAll(['git', 'curl', 'wget', 'python3', 'gcc', 'make', 'sudo'])
  const need = { ...toolProbe }
  if (toolProbe.gcc || toolProbe.make) {
    // 有 gcc 或 make 任一即视为构建工具链可用，不再单独提示缺 gcc/make
    delete need.gcc
    delete need.make
  }

  const lines = []
  const problems = []
  const installCmds = []

  lines.push('══════ coder176 环境体检 ══════')
  lines.push(`操作系统   : ${distro.name || distro.family} ${distro.version}  (${p})`)
  lines.push(`CPU 架构   : ${a}${a === 'x64' ? '（x86_64）' : a === 'arm64' ? '（ARM64）' : ''}`)
  if (c[0]) {
    const model = (c[0].model || '').replace(/\s+/g, ' ').trim()
    lines.push(`处理器     : ${model} · ${c.length} 核`)
  }
  if (a === 'x64') {
    lines.push(`AVX2 指令集: ${avx2 ? '✅ 支持（可跑 modern 版）' : '⚠️ 不支持（必须用 baseline 版）'}`)
  }
  if (p === 'linux') {
    lines.push(`C 库       : ${glibc.ok ? 'glibc ' + glibc.version : '⚠️ ' + glibc.note}`)
  }
  lines.push(`内存       : 总 ${fmtGB(total)} · 可用 ${fmtGB(free)}`)
  if (disk) lines.push(`工作盘可用 : ${fmtGB(disk)}`)
  lines.push(`Node 运行时: ${process.version}（本二进制已内嵌运行时，无需另装）`)

  // ---- 判定 ----
  if (a !== 'x64' && a !== 'arm64') {
    problems.push(`CPU 架构 ${a} 暂不支持预编译二进制`)
  }
  if (p === 'linux' && !glibc.ok) {
    problems.push('musl（Alpine）系统不适用 glibc 预编译包')
  }
  if (a === 'x64' && !avx2) {
    problems.push('CPU 不支持 AVX2 —— 请确保安装的是 baseline 变体（install.sh 会自动识别）')
  }
  if (total < 512 * 1024 * 1024) {
    problems.push(`内存仅 ${fmtMB(total)}，建议 1GB 以上`)
  }

  // 缺件建议（apt 系给 apt 命令，Arch 给 pacman）
  const missing = Object.keys(need).filter((k) => !need[k])
  if (missing.length) {
    const isApt = /debian|ubuntu/i.test(distro.family)
    const isPacman = /arch/i.test(distro.family)
    const aptPkg = { python3: 'python3', gcc: 'build-essential', make: 'build-essential' }
    const pkgs = [...new Set(missing.filter((m) => aptPkg[m]).map((m) => aptPkg[m]))]
    const cmd = isApt && pkgs.length
      ? `sudo apt update && sudo apt install -y ${pkgs.join(' ')}`
      : isPacman && pkgs.length
        ? `sudo pacman -S --needed ${pkgs.join(' ')}`
        : ''
    if (cmd) {
      lines.push('')
      lines.push('缺少的可选工具：' + missing.join('、'))
      lines.push('建议安装：' + cmd)
      installCmds.push(cmd)
    }
  }

  if (problems.length) {
    lines.push('')
    lines.push('⚠️ 发现问题：')
    for (const x of problems) lines.push('  - ' + x)
  } else {
    lines.push('')
    lines.push('✅ 环境检查通过，可以正常使用。')
  }
  lines.push('')
  lines.push('提示：想继续配置 API Key，运行  coder176 config init')
  lines.push('══════')

  return { ok: problems.length === 0, lines, problems, installCmds }
}
