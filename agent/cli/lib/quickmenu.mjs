/**
 * 快捷菜单（quick menu）——面向小白用户的 1-9 数字直达。
 *
 * 设计要点：
 * - 每项只是一句**自然语言指令**，交给智能体执行（而不是硬编码 shell），
 *   这样菜单能理解"顺手把输入法也装了"这类上下文，而非死板的固定脚本。
 * - 菜单内容外置到 ~/.config/coder176/menu.json，用户可自行增删改（改完 `/menu reload` 生效），
 *   不必等发版。内置项作为兜底（文件不存在时用）。
 * - 指令里不写死任何密钥/密码；涉及 sudo 的交给智能体在终端里向用户确认。
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** 内置默认菜单（9 项：Linux 环境 setup 高频操作） */
export const DEFAULT_MENU = [
  {
    key: '1',
    title: '装常用软件',
    hint: 'Firefox / Chrome / VS Code / git 等',
    prompt:
      '帮我安装常用的开发软件：git、curl、wget、vim、build-essential。' +
      '请先告诉我你准备装哪些、占用多大空间，我确认后再执行。' +
      '如果 sudo 需要密码，请给出完整命令让我自己执行。',
  },
  {
    key: '2',
    title: '配置软件源 / 换国内镜像',
    hint: 'apt 换阿里/清华镜像，加速下载',
    prompt:
      '帮我把 apt 换到国内镜像源（优先阿里云或清华，Debian/Ubuntu 都要覆盖），' +
      '换之前先备份原 sources.list，并说明换完怎么恢复。',
  },
  {
    key: '3',
    title: '系统更新 + 依赖修复',
    hint: 'apt update / upgrade / autoremove',
    prompt:
      '帮我做一次系统更新：先 apt update，再 apt upgrade，最后 apt autoremove 清理不再需要的包。' +
      '每一步执行前告诉我你要做什么；如果某步可能影响系统，请先给出回滚方法。',
  },
  {
    key: '4',
    title: '清理磁盘空间',
    hint: '查占用大户，安全清理缓存',
    prompt:
      '帮我清理磁盘空间。先分析哪些目录占用最大（不要删任何东西），把结果告诉我，' +
      '再列出你建议清理的项（apt 缓存、旧内核、临时文件等），等我确认后才执行删除。',
  },
  {
    key: '5',
    title: '装中文输入法',
    hint: 'fcitx5 / ibus + 中文',
    prompt:
      '帮我安装中文输入法（优先 fcitx5，配拼音），并说明如何在图形界面里切换输入法。' +
      '如果需要注销重登才生效，请明确告诉我。',
  },
  {
    key: '6',
    title: '装中文 / 中文字体',
    hint: 'fonts-noto-cjk 等',
    prompt:
      '帮我装中文字体（fonts-noto-cjk、fonts-wqy-zenhei 等），' +
      '并把系统语言环境变量设为中文（locale），告诉我需要重启哪些程序才生效。',
  },
  {
    key: '7',
    title: '查看硬件与系统信息',
    hint: 'CPU / 内存 / 硬盘 / 温度',
    prompt:
      '帮我查一下这台机器的硬件和系统信息：CPU 型号与核数、内存总量与已用、' +
      '各硬盘容量与占用、显卡、运行时间、温度（如果能读到）。请整理成清晰的表格。',
  },
  {
    key: '8',
    title: '排查网络问题',
    hint: 'ping / DNS / 代理 / 端口',
    prompt:
      '帮我排查网络问题：能否 ping 通外网、DNS 解析是否正常、默认路由是否正确、' +
      '是否有代理环境变量干扰。如果需要执行 ping/curl 等命令，先告诉我你打算执行什么。',
  },
  {
    key: '9',
    title: '设置定时任务',
    hint: 'cron / systemd timer',
    prompt:
      '帮我设置一个定时任务（先问清：执行什么、什么频率、是否开机自启），' +
      '然后用 cron 或 systemd timer 实现，并把查看/修改/停用的命令都告诉我。',
  },
]

/**
 * 读取用户自定义菜单。
 * @param {string} configHome 配置目录（~/.config/coder176）
 * @returns {Array<{key,title,hint,prompt}>} 用户菜单优先，解析失败或不存在则用内置
 */
export function loadMenu(configHome) {
  try {
    const p = join(configHome, 'menu.json')
    if (!existsSync(p)) return DEFAULT_MENU
    const arr = JSON.parse(readFileSync(p, 'utf8'))
    if (!Array.isArray(arr) || !arr.length) return DEFAULT_MENU
    // 过滤非法项，补齐缺省字段
    const clean = arr
      .filter((x) => x && (x.key || x.title) && x.prompt)
      .map((x, i) => ({
        key: String(x.key || i + 1),
        title: String(x.title || '未命名'),
        hint: String(x.hint || ''),
        prompt: String(x.prompt),
      }))
    return clean.length ? clean : DEFAULT_MENU
  } catch {
    return DEFAULT_MENU
  }
}

/** 渲染菜单文本（R6：非数组/空数组脏输入回退内置菜单，不抛异常） */
export function renderMenu(items) {
  const list = Array.isArray(items) && items.length ? items : DEFAULT_MENU
  const lines = ['', '──────────── 快捷菜单（输入数字直接执行）────────────']
  for (const it of list) {
    if (!it || typeof it !== 'object') continue
    lines.push(`  ${String(it.key ?? '?')}. ${String(it.title ?? '未命名')}${it.hint ? '  — ' + String(it.hint) : ''}`)
  }
  lines.push('  /menu        重新显示本菜单')
  lines.push('  /menu edit   编辑菜单（~/.config/coder176/menu.json）')
  lines.push('  /yolo       切换自动授权')
  lines.push('  exit        退出')
  lines.push('──────────────────────────────────────────────────')
  return lines.join('\n')
}
