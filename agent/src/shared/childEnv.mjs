/**
 * childEnv.ts —— 子进程环境的凭据剥离规则（CLI 与桌面端唯一实现）
 *
 * 背景（ISSUE #50）：`run_command` 是模型可直接发起的工具。若全量透传 `process.env`，
 * 提示词注入只需 `node -p process.env` 就能把应用自身/第三方凭据读进工具输出 →
 * 回灌模型上下文、落 session JSONL、进 --verbose 日志。
 *
 * 为什么按命名模式剥、而不是继续扩固定名单：名单永远追不上「换个厂商换个名字」，
 * 而且两端（cli/lib/proc.mjs、src/main/platform.ts）各抄一份名单必然修一边漏一边。
 *
 * 为什么不全量重建白名单：PATH / HOME / LANG / LD_LIBRARY_PATH / 代理变量都是子进程
 * 正常工作所必需，重建白名单迟早漏掉某个平台变量而让命令莫名失败。剥离敏感名是
 * 「够用且不误伤」的折中 —— 而 PRESERVED_* 是这份折中的护栏。
 */

/** 固定名黑名单（不依赖模式的显式清单，模式变了也要剥） */
export const CREDENTIAL_ENV_NAMES                    = [
  '176CODER_API_KEY',
  'C176CODER_API_KEY',
  'CODER176_API_KEY',
  '176CODER_RELAY_TOKEN',
  'C176CODER_RELAY_TOKEN',
  'CODER176_RELAY_TOKEN',
  'CODER176_AUTH',
  '176CODER_AUTH',
  'GITHUB_TOKEN',
  'GH_TOKEN',
  'NPM_TOKEN'
]

/**
 * 命名模式（来自 ISSUE #125 的 CLI 实现 + ISSUE #50 方案 A 的补强）。
 *
 * 每条都要求「凭据词是完整词元」：`KEY` 前面必须是 `_` 或行首，避免误伤
 * `MONKEY`（含 KEY 子串）、`KEYBOARD_LAYOUT` 这类正常变量，也避免 `AWS_REGION` 被剥。
 *
 * 与纯 `(^|_)(KEY|...)(_|$)` 相比，这里把「厂商名 + KEY」也算进来
 * （`STRIPE_KEY` / `SENDGRID_KEY` / `OPENAI_KEY`），并显式排除 KEYBOARD 系列。
 */
export const CREDENTIAL_ENV_PATTERNS                    = [
  // 各家模型 / 云厂商的 key（OPENAI_API_KEY、AZURE_OPENAI_KEY、DEEPSEEK_API_KEY…）
  /(^|_)(API|ACCESS|SECRET|PRIVATE|MASTER|ENCRYPTION|SIGNING|SERVICE|ACCOUNT|LICENSE)(_KEY|_KEYS)$/i,
  /_API_KEY$/i,
  // 以 `_KEY` 结尾（STRIPE_KEY / OPENAI_KEY …）。排除 MONKEY / KEYBOARD_* 这类
  // 「KEY 只是别的单词前缀」的情形，故用负向先行断言。
  /_(?!BOARD|WORDS?|STROKES?|NOTE|RING|BINDING|MAP|PRESS|UP|DOWN|REPEAT|EVENT|CODE)[A-Z]*KEY$/i,
  // 通用密钥 / 口令 / 凭据词尾
  /(^|_)(SECRET|SECRETS|PASSWORD|PASSWD|PASSPHRASE|CREDENTIAL|CREDENTIALS|TOKEN|TOKENS|AUTH|AUTHORIZATION)$/i,
 // （#753）：凭据词**紧贴厂商前缀**、前面没有 `_` 的形态。
  // `PGPASSWORD` / `REDISPASSWORD` 此前全落空 —— 而 `PG_PASSWORD` 会被上面那条剥掉，
  // 同一个口令换个写法就一个剥一个不剥。这里限定前缀为已知的数据库/缓存客户端名，
  // 避免把 `MYPASSWORD` 之外的普通词误伤。
  /^(PG|MYSQL|MARIADB|REDIS|MONGO|MSSQL|ORACLE|CLICKHOUSE|RABBITMQ)(PASSWORD|PASSWD|PWD)$/i,
  // `MYSQL_PWD` / `PGPASSWORD` 这类「客户端名 + PWD」的短口令约定
  /_PWD$/i,
  // AWS：SECRET_ACCESS_KEY 已由上面覆盖，这里补 access key id / session token
  /^AWS_(ACCESS_KEY_ID|SESSION_TOKEN)$/i,
  // 本家 CLI 的三种历史拼写前缀：CODER176_ / C176CODER_ / 176CODER_
  /^(C176|176)?CODER176_/i
]

/** 豁免名单：子进程正常工作所必需，或名字像凭据但不是凭据 */
export const PRESERVED_ENV_NAMES                    = [
  'PATH',
  'HOME',
  'LANG',
  'LD_LIBRARY_PATH',
  'SSH_AUTH_SOCK', // 含 AUTH，但是 socket 路径而非凭据
  'AWS_PROFILE', // 只是 profile 名，凭据在 ~/.aws 或 *_ACCESS_KEY 里
  'PUBLIC_KEY', // 公钥不是凭据
  'SSH_PUBLIC_KEY',
  'SIGNING_PUBLIC_KEY'
]

/** 豁免后缀模式：HTTP_PROXY / HTTPS_PROXY / NO_PROXY / ALL_PROXY 全保留 */
export const PRESERVED_ENV_PATTERN = /_PROXY$/i

/**
 * 值里可能带 userinfo 的连接串：`*_URL` / `*_URI` / `*_DSN` / `*_CONNECTION_STRING`。
 *
 * 这类变量**不整体剥掉**（DATABASE_URL 常是构建/迁移脚本的必需项），
 * 而是把 `user:password@` 的 password 段替换成 `***`。见 `redactUrlUserInfo`。
 */
export const CREDENTIAL_URL_PATTERN = /(^|_)(URL|URI|DSN|CONNECTION_STRING)$/i

/**
 * 脱敏连接串里的 userinfo：
 *   postgres://user:pass@host/db   → postgres://user:***@host/db
 *   redis://:pass@host:6379        → redis://:***@host:6379
 *   postgres://user@host/db        → postgres://***@host/db   （用户名也可当凭据）
 * 无 userinfo、或不是 `scheme://` 形式时原样返回。
 */
export function redactUrlUserInfo(value        )         {
  const withScheme = value.replace(
    /^([a-z][a-z0-9+.-]*:\/\/)([^/?#@\s]*)@/i,
    (_m, scheme        , userinfo        ) => {
      const idx = userinfo.indexOf(':')
      if (idx === -1) return `${scheme}***@`
      return `${scheme}${userinfo.slice(0, idx)}:***@`
    }
  )
  if (withScheme !== value) return withScheme
 // （#753）：值里没有 `scheme://` 时上面的正则整条不匹配，`user:pass@host/db`
  // 这种被剥掉 scheme 的写法就原样透传 —— 变量名明明命中了 `*_URL`/`*_DSN`，
  // 结果 `node -p process.env.DATABASE_URL` 仍能读到口令。这里补无 scheme 形态。
  return value.replace(/^([^/?#@\s:]+):([^/?#@\s]*)@/, (_m, user        ) => `${user}:***@`)
}


/**
 * 固定名补充：只在**整个名字相等**时命中。
 *
 * `GOOGLE_APPLICATION_CREDENTIALS` 的复数写法不满足 `CREDENTIAL(_|$)`，而它是 GCP 的
 * 服务账号凭据路径（指向真实密钥文件），属于必须剥的硬凭据。
 */
export const CREDENTIAL_ENV_EXACT                    = ['GOOGLE_APPLICATION_CREDENTIALS']

/** 该变量名是否应从子进程环境中剥离（大小写不敏感，Windows 语义） */
export function isCredentialEnvName(name        )          {
  const upper = name.toUpperCase()
  if (PRESERVED_ENV_NAMES.some((n) => n.toUpperCase() === upper)) return false
  if (PRESERVED_ENV_PATTERN.test(upper)) return false
  if (CREDENTIAL_ENV_EXACT.some((n) => n.toUpperCase() === upper)) return true
  return (
    CREDENTIAL_ENV_NAMES.some((n) => n.toUpperCase() === upper) ||
    CREDENTIAL_ENV_PATTERNS.some((re) => re.test(upper))
  )
}

/**
 * 构造子进程环境：剥掉凭据，其余原样保留。
 * `extra` 是调用方的业务变量（如 DEBIAN_FRONTEND / FORCE_COLOR），优先级最高。
 */
export function buildChildEnv(
  base                                     = process.env,
  extra                         
)                         {
  const out                         = {}
  for (const [k, v] of Object.entries(base)) {
    if (v === undefined) continue
    if (isCredentialEnvName(k)) continue
    // 连接串不整条剥掉，只把 userinfo 里的口令打码（方案 A）
    out[k] = CREDENTIAL_URL_PATTERN.test(k) ? redactUrlUserInfo(v) : v
  }
  if (extra) for (const [k, v] of Object.entries(extra)) out[k] = v
  return out
}
