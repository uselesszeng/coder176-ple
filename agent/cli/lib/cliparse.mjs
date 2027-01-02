/**
 * cliparse.mjs —— CLI argv 解析（纯函数，从 coder176.mjs 抽出，R6 monkey 轮）
 *
 * 为什么单独成文件：coder176.mjs 首行带 `#!` shebang，vite-node/vitest 的 SSR
 * transform 会把 import 前置、shebang 留在文件中段 —— 测试进程内 import 该文件
 * 必然 SyntaxError（node --check 反而是过的）。把纯逻辑 parseArgs 抽到无 shebang
 * 的 lib 模块后，测试可直接 import；coder176.mjs 保持 re-export 兼容旧用法。
 *
 * 约定（monkey3/monkey6 用例钉死）：
 *  - 不认识的 flag/值一律进 positional，绝不抛异常；
 *  - 值类参数缺值返回 { error }（结构化），不静默吞掉；
 *  - -p 可重复出现并合并；--timeout 交由上层做 >0 校验（这里只 Number()）。
 */

/**
 * @param {string[]} argv
 * @returns {{ prompt: string[], yolo: boolean, cwd: string, timeout: number, json: boolean, model: string, resume: string, config: string, verbose: boolean, help: boolean, version: boolean, update: boolean, updateVersion: string, updateBaseUrl: string, relay: string, relayToken: string, allowAny: boolean, positional: string[], error?: string }}
 */
export function parseArgs(argv) {
  const out = { prompt: [], yolo: false, cwd: '', timeout: NaN, json: false, model: '', resume: '', config: '', verbose: false, help: false, version: false, update: false, updateVersion: '', updateBaseUrl: '', relay: '', relayToken: '', allowAny: false, positional: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const next = () => argv[++i]
    // POSIX `--` 分隔符：其后**所有**元素一律当位置参数，不再当 flag 解析。
    // 此前缺这个分支，`--` 只把自己推进 positional，循环继续把后面的 --json/--yolo
    // 当 flag 吃掉并生效 —— 既静默改义（意外进 JSON 模式/开启全自动授权），
    // 又静默丢参（调用方拿不到原始参数）（issue #47）。
    if (a === '--') {
      out.positional.push(a, ...argv.slice(i + 1))
      break
    }
    switch (a) {
      case '-p': case '--prompt': { const v = next(); if (v == null) return { error: '-p 需要一个提示词参数' }; out.prompt.push(v); break }
      case '-y': case '--yolo': out.yolo = true; break
      case '--cwd': { const v = next(); if (v == null) return { error: '--cwd 需要一个目录参数' }; out.cwd = v; break }
      case '--timeout': { const v = next(); if (v == null) return { error: '--timeout 需要一个分钟数' }; out.timeout = Number(v); break }
      case '--json': out.json = true; break
      case '-m': case '--model': { const v = next(); if (v == null) return { error: '-m 需要一个模型 ID' }; out.model = v; break }
      case '--resume': { const v = next(); if (v == null) return { error: '--resume 需要一个会话 ID' }; out.resume = v; break }
      case '--config': { const v = next(); if (v == null) return { error: '--config 需要一个文件路径' }; out.config = v; break }
      case '--verbose': out.verbose = true; break
      case '--help': case '-h': out.help = true; break
      case '--version': case '-v': out.version = true; break
      case '--update': out.update = true; break
      case '--update-version': { const v = next(); if (v == null) return { error: '--update-version 需要指定目标版本' }; out.updateVersion = v; break }
      case '--update-base-url': { const v = next(); if (v == null) return { error: '--update-base-url 需要一个 URL' }; out.updateBaseUrl = v; break }
      case '--relay': { const v = next(); if (v == null) return { error: '--relay 需要中转地址（host 或 host:port）' }; out.relay = v; break }
      case '--relay-token': { const v = next(); if (v == null) return { error: '--relay-token 需要中转服务口令（relay 启动时 --token-file 的内容）' }; out.relayToken = v; break }
      case '--allow-any': out.allowAny = true; break
      default: out.positional.push(a)
    }
  }
  return out
}
