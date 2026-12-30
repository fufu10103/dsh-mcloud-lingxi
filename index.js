/**
 * 移动云盘「灵犀」as a DSH model provider.
 *
 * The Host half of the bundle. It contributes one provider route to `ctx.llm`,
 * a place in the Models page where the token is entered, and the two commands
 * that cover the rest — signing in through a browser, and reading the account
 * status.
 *
 * The token lives in the credential **reference** half of the seam
 * (`MCLOUD_API_KEY`), not in a credential record. That choice is what makes the
 * standard Models page work with no bespoke UI: its API-key field stores a
 * value under exactly that kind of reference, so pasting a token there needs
 * nothing from this plugin. The same reference is also readable from the
 * environment, so a deployment can supply the token that way instead.
 */

import { randomBytes } from 'node:crypto'
import { mkdtemp, open as fsOpen, rm as fsRm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import z from '@deepseek-ai/schemastery'
import { credentialRef } from '@deepseek-ai/dsh-credentials'

import { MCloudAdapter, PROVIDER_ID } from './src/adapter.js'
import { accountLabel, isExpired, maskPhone, normalizeCredential, tokenExpiryInfo } from './src/credential.js'
import { formatTokens } from './src/format.js'
import { accountModels, ensureUserId, forgetAccount, isAccountBusy } from './src/account.js'
import { browserLoginAvailable, SIGN_IN_METHOD, startBrowserLogin } from './src/login.js'
import { readTokenBenefit } from './src/wire.js'
import { createCreditReader } from './src/credits.js'
import { readPrefs, writePrefs } from './src/prefs.js'
import { looksMultimodal } from './src/vision.js'
import {
  createPoolAccountSpec,
  normalizePoolMetas,
  pickDriveAccount,
  PRIMARY_ACCOUNT_ID,
  resolvePoolAccounts,
  selectChatCandidates,
} from './src/pool.js'
import {
  cancelShareLinks,
  classifyPreviewFile,
  cleanupChatAttachments,
  copyDriveItems,
  createDriveFolder,
  createShareLink,
  formatBytes,
  getDiskQuota,
  getDownloadUrl,
  listDrive,
  listRecycleBin,
  listShareLinks,
  moveDriveItems,
  readDrivePreview,
  renameDriveItem,
  restoreRecycleBinItems,
  searchDrive,
  trashDriveItems,
  uploadDriveBuffer,
  uploadDriveFile,
} from './src/drive.js'
import { createDriveTools, normalizeAllowedPaths } from './src/drive-tools.js'

/** 额度读取缓存（60s TTL + 单飞），进程内共享。 */
const creditReader = createCreditReader({ ttlMs: 60_000 })

const PROVIDER_NAME = '移动云盘灵犀'

/**
 * The credential reference this provider reads.
 *
 * The name matches what the Models page derives for a route it has no
 * `apiKeyEnv` for (`<ROUTE>_API_KEY`), so a key typed there lands here.
 */
export const CREDENTIAL_REF = 'MCLOUD_API_KEY'

/** Plugin configuration. */
export const Config = z.object({
  /** Name shown in provider and model selectors. */
  displayName: z.string().default(PROVIDER_NAME),
  /** Whether the sign-in command may open a browser window. */
  allowBrowserLogin: z.boolean().default(true),
  /** Where this provider's profile sits in the Models page. */
  account: z.object({
    /** Credential reference holding the Basic token; empty uses `MCLOUD_API_KEY`. */
    apiKeyEnv: z.string().default(''),
  }).default({ apiKeyEnv: '' }),
  /** 在输入框工具行显示剩余额度。 */
  showCreditDock: z.boolean().default(true),
  /** 显示模型与倍率。 */
  showModelDetail: z.boolean().default(true),
  /** 模型选择器里出现的模型 id 白名单；空数组表示全部。 */
  enabledModels: z.array(z.string()).default([]),
  /** 按模型覆盖倍率（modelCode → 数字，如 0.18）。 */
  modelRatios: z.dict(z.number()).default({}),
  /** 额外标记为多模态的模型 id（上游没给视觉字段时用来纠正）。 */
  visionModels: z.array(z.string()).default([]),
  /** 是否注册移动云盘 Agent 工具（mcloud_drive_*）。 */
  enableDriveTools: z.boolean().default(true),
  /** 移动云盘只读保护模式（禁止上传/新建/改名/移动/复制/移入回收站）。 */
  driveReadOnly: z.boolean().default(false),
  /** Agent 允许访问的云盘目录白名单；空数组表示不限制。 */
  driveAllowedPaths: z.array(z.string()).default([]),
  /** 灵犀对话默认是否开启联网搜索。 */
  webSearchEnabled: z.boolean().default(true),
  /** 多账号池是否在主账号异常/额度耗尽时自动故障转移。 */
  autoFailover: z.boolean().default(true),
})

/**
 * The one route the settings page calls to start a browser sign-in.
 *
 * A bundle's Client half cannot call its Host half directly — the package RPC
 * channel is reserved for dynamically defined packages. What a bundle *can* do
 * is register an exact Fetch route on Connection's shared `/api` channel, which
 * is already behind the host/origin fence and browser authentication; the
 * settings page then reaches it with an ordinary same-origin `fetch` carrying
 * its cookie. That is the whole bridge, and it needs no code generation.
 *
 * `GET` reports, `POST` starts. Reporting is separate from starting because a
 * sign-in waits for a human to scan a code: the start must return immediately,
 * or the browser would hold one request open for minutes.
 */
const SIGN_IN_ROUTE = '/api/mcloud-lingxi/login'

/** 对话底部额度条 / 设置卡片读的状态。 */
const STATUS_ROUTE = '/api/mcloud-lingxi/status'
/** 底部那一行的显隐开关读写。 */
const DOCK_ROUTE = '/api/mcloud-lingxi/dock'
/** 模型选择器白名单读写。 */
const ENABLED_MODELS_ROUTE = '/api/mcloud-lingxi/enabled-models'
/** 多账号池管理路由。 */
const ACCOUNTS_ROUTE = '/api/mcloud-lingxi/accounts'
/** 对话选项（联网搜索、多账号故障转移）读写路由。 */
const CHAT_PREFS_ROUTE = '/api/mcloud-lingxi/chat'
/** 移动云盘工具开关、只读保护与目录白名单读写。 */
const DRIVE_ROUTE = '/api/mcloud-lingxi/drive'
/** 移动云盘面板浏览与操作路由。 */
const DRIVE_QUOTA_ROUTE = '/api/mcloud-lingxi/drive/quota'
const DRIVE_LIST_ROUTE = '/api/mcloud-lingxi/drive/list'
const DRIVE_SEARCH_ROUTE = '/api/mcloud-lingxi/drive/search'
const DRIVE_LINK_ROUTE = '/api/mcloud-lingxi/drive/link'
const DRIVE_PREVIEW_ROUTE = '/api/mcloud-lingxi/drive/preview'
const DRIVE_CLEANUP_ROUTE = '/api/mcloud-lingxi/drive/chat-attachments'
const DRIVE_TRASH_ROUTE = '/api/mcloud-lingxi/drive/trash'
const DRIVE_SHARES_ROUTE = '/api/mcloud-lingxi/drive/shares'
const DRIVE_ACTION_ROUTE = '/api/mcloud-lingxi/drive/action'
const DRIVE_UPLOAD_ROUTE = '/api/mcloud-lingxi/drive/upload'
const DRIVE_UPLOAD_INIT_ROUTE = '/api/mcloud-lingxi/drive/upload/init'
const DRIVE_UPLOAD_CHUNK_ROUTE = '/api/mcloud-lingxi/drive/upload/chunk'
const DRIVE_UPLOAD_FINISH_ROUTE = '/api/mcloud-lingxi/drive/upload/finish'
const DRIVE_UPLOAD_ABORT_ROUTE = '/api/mcloud-lingxi/drive/upload/abort'
const MAX_BROWSER_UPLOAD_BYTES = 32 * 1024 * 1024
const MAX_PANEL_CHUNKED_UPLOAD_BYTES = 512 * 1024 * 1024
const MAX_PANEL_CHUNK_BYTES = 8 * 1024 * 1024
const MAX_ACTIVE_UPLOAD_SESSIONS = 8
const UPLOAD_SESSION_TTL_MS = 30 * 60 * 1000

/** Everything the page needs to render the sign-in state. */
const SIGN_IN_IDLE = Object.freeze({ phase: 'idle', account: '', reason: '' })

export const inject = ['llm']
export const name = 'mcloud-lingxi'

/** The reference this instance actually reads. */
export function credentialReferenceOf(config) {
  const named = typeof config?.account?.apiKeyEnv === 'string' ? config.account.apiKeyEnv.trim() : ''
  return credentialRef(named || CREDENTIAL_REF)
}

/**
 * Resolve the stored token, or explain what is missing.
 *
 * The reference is resolved per call rather than cached: a token replaced in
 * the Models page must reach the next request without a restart.
 */
async function readCredentialOf(ctx, config) {
  const reference = credentialReferenceOf(config)
  const credentials = ctx.get('credentials')
  if (credentials === undefined) {
    throw Object.assign(new Error('这个环境没有凭据服务，无法读取移动云盘令牌'), { code: 'NO_CREDENTIAL_STORE' })
  }
  const resolved = await credentials.resolve(reference)
  const raw = resolved?.value
  if (!raw) {
    throw Object.assign(new Error(
      `还没有登录移动云盘：在设置页「移动云盘」里粘贴 Basic 令牌，`
      + `或运行 /mcloud-login 用浏览器登录（令牌存放在 ${reference}）`,
    ), { code: 'MISSING_CREDENTIAL' })
  }
  const normalized = normalizeCredential(raw)
  if (!normalized.ok) {
    throw Object.assign(new Error(`保存的令牌无效：${normalized.message}`), { code: 'INVALID_CREDENTIAL' })
  }
  if (isExpired(normalized.credential)) {
    throw Object.assign(new Error(
      `令牌已在 ${normalized.credential.expiresAt} 过期：重新登录移动云盘，或粘贴一条新的 Basic 令牌`,
    ), { code: 'AUTH', status: 401 })
  }
  return normalized.credential
}

/** Store one normalised token where both the Models page and this plugin read it. */
async function writeCredential(ctx, config, credential) {
  const credentials = ctx.get('credentials')
  if (credentials === undefined) throw new Error('这个环境没有凭据服务，令牌存不下来')
  const reference = credentialReferenceOf(config)
  let previousAuth = ''
  try {
    const prevRaw = (await credentials.resolve(reference))?.value
    const prevNorm = prevRaw ? normalizeCredential(prevRaw) : null
    if (prevNorm?.ok) previousAuth = prevNorm.credential.authorization
  } catch { /* 读取旧凭据失败不影响写入 */ }
  await credentials.set(reference, credential.base64)
  // 令牌换了，同时作废旧令牌与新令牌的额度和账号缓存，避免旧态残留。
  const nextAuth = credential.authorization || `Basic ${credential.base64}`
  for (const auth of new Set([previousAuth, nextAuth].filter(Boolean))) {
    try { creditReader.invalidate(auth) } catch { /* ignore */ }
    try { forgetAccount(auth) } catch { /* ignore */ }
  }
}

/** 有效显示开关：偏好文件优先，缺省回落 Config。 */
function dockStateOf(config) {
  const prefs = readPrefs()
  const credits = typeof prefs.showCreditDock === 'boolean' ? prefs.showCreditDock : config?.showCreditDock !== false
  const modelDetail = typeof prefs.showModelDetail === 'boolean' ? prefs.showModelDetail : config?.showModelDetail !== false
  return { credits, modelDetail }
}

/** 有效移动云盘工具策略：偏好文件优先，缺省回落 Config。 */
function driveStateOf(config) {
  const prefs = readPrefs()
  const enabled = typeof prefs.enableDriveTools === 'boolean' ? prefs.enableDriveTools : config?.enableDriveTools !== false
  const readOnly = typeof prefs.driveReadOnly === 'boolean' ? prefs.driveReadOnly : config?.driveReadOnly === true
  const rawAllowed = Array.isArray(prefs.driveAllowedPaths)
    ? prefs.driveAllowedPaths
    : Array.isArray(config?.driveAllowedPaths) ? config.driveAllowedPaths : []
  let allowedPaths = []
  try { allowedPaths = normalizeAllowedPaths(rawAllowed) } catch { allowedPaths = [] }
  const defaultAccountId = typeof prefs.defaultDriveAccountId === 'string' ? prefs.defaultDriveAccountId.trim() : ''
  return { enabled, readOnly, allowedPaths, defaultAccountId }
}

/** 灵犀对话联网搜索开关：偏好优先，缺省回落 Config。 */
function effectiveWebSearch(config) {
  const prefs = readPrefs()
  if (typeof prefs.webSearchEnabled === 'boolean') return prefs.webSearchEnabled
  return config?.webSearchEnabled !== false
}

/** 多账号自动故障转移开关：偏好优先，缺省回落 Config。 */
function effectiveAutoFailover(config) {
  const prefs = readPrefs()
  if (typeof prefs.autoFailover === 'boolean') return prefs.autoFailover
  return config?.autoFailover !== false
}

/** 解析当前所有配置的多账号池状态（不缓存明文令牌）。 */
async function readPoolOf(ctx, config) {
  return resolvePoolAccounts({
    credentials: ctx.get('credentials'),
    primaryRef: credentialReferenceOf(config),
    rawAccounts: readPrefs().accounts,
  })
}

/** 为云盘面板、工具或 /mcloud-ls 读取目标账号凭据。 */
async function readDriveAccountOf(ctx, config, accountId = '') {
  const pool = await readPoolOf(ctx, config)
  const drive = driveStateOf(config)
  return pickDriveAccount(pool, { accountId, defaultDriveAccountId: drive.defaultAccountId })
}

/** 将令牌写入指定账号槽位（主账号或池内新增/已有账号），并清理缓存。 */
async function writePoolAccountCredential(ctx, config, { targetAccountId = PRIMARY_ACCOUNT_ID, label = '', credential, mode = 'primary' }) {
  const credentials = ctx.get('credentials')
  if (credentials === undefined) throw new Error('这个环境没有凭据服务，令牌存不下来')
  const primaryRef = credentialReferenceOf(config)
  const metas = normalizePoolMetas(readPrefs().accounts, primaryRef)

  let targetRef = primaryRef
  let finalAccountId = PRIMARY_ACCOUNT_ID
  if (mode === 'add') {
    const spec = createPoolAccountSpec({ existingIds: metas.map((item) => item.id), label })
    targetRef = spec.credentialRef
    finalAccountId = spec.id
    const nextMetas = [
      ...metas.map(({ id, label: l, credentialRef: r, enabled, priority }) => ({ id, label: l, credentialRef: r, enabled, priority })),
      { ...spec, priority: metas.length },
    ]
    if (!saveWritablePrefs({ accounts: nextMetas })) throw new Error('无法保存多账号元数据')
  } else if (targetAccountId && targetAccountId !== PRIMARY_ACCOUNT_ID) {
    const match = metas.find((item) => item.id === targetAccountId)
    if (!match) throw new Error(`找不到目标账号：${targetAccountId}`)
    targetRef = match.credentialRef
    finalAccountId = match.id
  }

  let previousAuth = ''
  try {
    const prevRaw = (await credentials.resolve(targetRef))?.value
    const prevNorm = prevRaw ? normalizeCredential(prevRaw) : null
    if (prevNorm?.ok) previousAuth = prevNorm.credential.authorization
  } catch { /* 读取旧凭据失败不影响写入 */ }
  await credentials.set(targetRef, credential.base64)
  const nextAuth = credential.authorization || `Basic ${credential.base64}`
  for (const auth of new Set([previousAuth, nextAuth].filter(Boolean))) {
    try { creditReader.invalidate(auth) } catch { /* ignore */ }
    try { forgetAccount(auth) } catch { /* ignore */ }
  }
  return { accountId: finalAccountId, credentialRef: targetRef }
}

/** 有效的可选模型白名单：偏好优先，缺省回落 Config；空数组=全部。 */
function effectiveEnabledModels(config) {
  const prefs = readPrefs()
  if (Array.isArray(prefs.enabledModels)) return prefs.enabledModels
  return Array.isArray(config?.enabledModels) ? config.enabledModels : []
}

/** 有效倍率表：Config 打底，偏好覆盖。 */
function effectiveRatios(config) {
  const prefs = readPrefs()
  const fromConfig = config?.modelRatios && typeof config.modelRatios === 'object' ? config.modelRatios : {}
  const fromPrefs = prefs.modelRatios && typeof prefs.modelRatios === 'object' ? prefs.modelRatios : {}
  return { ...fromConfig, ...fromPrefs }
}

/** 是否多模态：特征（含 v4.1-flash）+ Config.visionModels + 偏好 modelVision。 */
function effectiveVision(code, name, config) {
  if (looksMultimodal(code, name)) return true
  if (Array.isArray(config?.visionModels) && config.visionModels.includes(code)) return true
  const prefs = readPrefs()
  if (prefs.modelVision && prefs.modelVision[code] === true) return true
  if (prefs.modelVision && prefs.modelVision[code] === false) return false
  return false
}

/** 模型目录 → 状态接口条目（带倍率、能力与是否勾选）。 */
function modelEntriesOf(models, config) {
  const allowed = new Set(effectiveEnabledModels(config))
  const ratios = effectiveRatios(config)
  return (Array.isArray(models) ? models : [])
    .filter((model) => model.kind === 'chat')
    .map((model) => {
      const ratio = typeof ratios[model.code] === 'number' ? ratios[model.code] : undefined
      return {
        id: model.code,
        name: model.name || model.code,
        ability: model.ability || '',
        ...(ratio === undefined ? {} : { ratio }),
        enabled: allowed.size === 0 ? true : allowed.has(model.code),
        thinking: model.thinking === true,
        search: model.search === true,
        vision: model.vision === true || effectiveVision(model.code, model.name, config),
        context: Number(model.context) || 0,
        maxOutput: Number(model.maxOutput) || 0,
      }
    })
}

/** 写入偏好；写不了返回 false。 */
function saveWritablePrefs(patch) {
  try {
    writePrefs(patch)
    return true
  } catch {
    return false
  }
}

/** 统一 JSON 响应。 */
function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  })
}

/** 从 Fetch 请求里读 JSON 体（兼容 Request 与 Node 风格）。 */
async function readJsonBody(request) {
  try {
    if (typeof request.json === 'function') return await request.json()
  } catch { /* fall through */ }
  try {
    if (typeof request.text === 'function') return JSON.parse(await request.text())
  } catch { /* fall through */ }
  return {}
}

/**
 * 组装状态接口的返回体（聚合多账号池状态、总剩余额度、令牌到期预警与对话/云盘开关）。
 *
 * 未登录/凭据问题一律降级成 signedIn:false（HTTP 仍 200），让底部额度条显示
 * 「未登录」而不是整条消失；单账号额度拉取失败只写 creditsError，不影响其他账号与模型。
 */
async function buildStatus(ctx, config, { force = false } = {}) {
  const dock = dockStateOf(config)
  const drive = driveStateOf(config)
  const chat = {
    webSearchEnabled: effectiveWebSearch(config),
    autoFailover: effectiveAutoFailover(config),
  }
  const writable = true
  try {
    const pool = await readPoolOf(ctx, config)
    const configuredAccounts = pool.filter((item) => item.configured)
    if (!configuredAccounts.length) {
      const primaryRef = credentialReferenceOf(config)
      return {
        signedIn: false,
        reason: `还没有登录移动云盘：在设置页「移动云盘」里粘贴 Basic 令牌，或运行 /mcloud-login 用浏览器登录（令牌存放在 ${primaryRef}）`,
        accounts: [],
        models: [],
        dock,
        chat,
        drive,
        writable,
      }
    }
    const defaultDriveId = drive.defaultAccountId && configuredAccounts.some((a) => a.id === drive.defaultAccountId)
      ? drive.defaultAccountId
      : (configuredAccounts.find((a) => a.usable)?.id || configuredAccounts[0].id)

    const accountEntries = await Promise.all(configuredAccounts.map(async (item) => {
      let credits
      let creditsError
      if (item.usable && item.authorization) {
        try {
          const userId = await ensureUserId({ authorization: item.authorization })
          credits = await creditReader.read({ authorization: item.authorization, userId, force })
        } catch (error) {
          creditsError = String(error?.message ?? error)
        }
      } else if (item.error) {
        creditsError = item.error
      }
      return {
        id: item.id,
        label: item.label || item.masked || item.displayName,
        customLabel: item.label || '',
        masked: item.masked || '',
        isPrimary: item.isPrimary,
        isDriveDefault: item.id === defaultDriveId,
        enabled: item.enabled,
        priority: item.priority,
        usable: item.usable,
        expiresAt: item.expiresAt ?? null,
        expiry: item.expiry ?? tokenExpiryInfo(null),
        ...(credits === undefined ? {} : { credits }),
        ...(creditsError === undefined ? {} : { creditsError }),
      }
    }))

    const usableAccounts = configuredAccounts.filter((item) => item.usable && item.authorization)
    let models = []
    for (const candidate of usableAccounts) {
      try {
        models = await accountModels({ authorization: candidate.authorization })
        if (models.length) break
      } catch { /* try next */ }
    }

    const enabledWithCredits = accountEntries.filter((entry) => entry.enabled && entry.credits)
    const totalCredits = enabledWithCredits.length
      ? enabledWithCredits.reduce(
        (acc, entry) => ({
          granted: acc.granted + (Number(entry.credits.granted) || 0),
          used: acc.used + (Number(entry.credits.used) || 0),
          balance: acc.balance + (Number(entry.credits.balance) || 0),
        }),
        { granted: 0, used: 0, balance: 0 },
      )
      : undefined
    const primaryEntry = accountEntries.find((entry) => entry.isPrimary) || accountEntries[0]
    const firstError = accountEntries.find((entry) => entry.enabled && entry.creditsError)?.creditsError
    const expiringCount = accountEntries.filter((entry) => entry.enabled && entry.expiry?.status === 'expiring').length
    const expiredCount = accountEntries.filter((entry) => entry.enabled && entry.expiry?.status === 'expired').length

    return {
      signedIn: usableAccounts.length > 0,
      ...(usableAccounts.length === 0 ? { reason: primaryEntry?.creditsError || '所有已配置账号均已停用或令牌过期' } : {}),
      account: primaryEntry?.masked || primaryEntry?.label || '',
      expiresAt: primaryEntry?.expiresAt ?? null,
      expiry: primaryEntry?.expiry ?? tokenExpiryInfo(null),
      expiringCount,
      expiredCount,
      ...(totalCredits === undefined ? {} : { credits: totalCredits }),
      ...(totalCredits === undefined && firstError ? { creditsError: firstError } : {}),
      accounts: accountEntries,
      models: modelEntriesOf(models, config),
      dock,
      chat,
      drive: { ...drive, defaultAccountId: defaultDriveId },
      writable,
    }
  } catch (error) {
    return {
      signedIn: false,
      reason: String(error?.message ?? error),
      accounts: [],
      models: [],
      dock,
      chat,
      drive,
      writable,
    }
  }
}

/** Read the account pool's state for `/mcloud` status text. */
async function describeAccount(ctx, config) {
  const pool = await readPoolOf(ctx, config)
  const configured = pool.filter((item) => item.configured)
  if (!configured.length) {
    await readCredentialOf(ctx, config)
  }
  const usable = configured.filter((item) => item.usable && item.authorization)
  if (!usable.length) {
    const first = configured[0]
    throw Object.assign(new Error(first?.error || '所有已配置账号均已停用或令牌已过期'), { code: first?.errorCode || 'AUTH', status: 401 })
  }
  const primary = usable[0]
  const models = await accountModels({ authorization: primary.authorization }).catch(() => [])
  const chatModels = models.filter((model) => model.kind === 'chat')
  const summaries = await Promise.all(configured.map(async (item) => {
    let benefit = null
    if (item.usable && item.authorization) {
      try {
        const userId = await ensureUserId({ authorization: item.authorization })
        benefit = await readTokenBenefit({ authorization: item.authorization, userId })
      } catch { benefit = null }
    }
    return {
      id: item.id,
      label: item.label || item.masked || item.displayName,
      masked: item.masked,
      enabled: item.enabled,
      usable: item.usable,
      expiresAt: item.expiresAt,
      expiry: item.expiry,
      balanceNum: benefit ? benefit.balance : null,
      balance: benefit ? formatTokens(benefit.balance) : '',
      granted: benefit ? formatTokens(benefit.granted) : '',
    }
  }))
  const totalBalanceNum = summaries
    .filter((entry) => entry.enabled && entry.balanceNum !== null)
    .reduce((sum, entry) => sum + entry.balanceNum, 0)
  const hasAnyBalance = summaries.some((entry) => entry.enabled && entry.balanceNum !== null)
  return {
    account: primary.masked || primary.displayName,
    expiresAt: primary.expiresAt,
    expiry: primary.expiry,
    models: chatModels.length,
    modelNames: chatModels.map((model) => model.name || model.code),
    balance: summaries[0]?.balance || '',
    granted: summaries[0]?.granted || '',
    totalBalance: hasAnyBalance ? formatTokens(totalBalanceNum) : '',
    accounts: summaries,
    webSearchEnabled: effectiveWebSearch(config),
    autoFailover: effectiveAutoFailover(config),
  }
}

/**
 * Register the provider route and the two commands.
 *
 * @param ctx the plugin context.
 * @param config validated plugin configuration.
 */
export function apply(ctx, config) {
  const displayName = config.displayName || PROVIDER_NAME
  const attachments = ctx.get('attachments')

  const adapter = new MCloudAdapter({
    displayName,
    readCredential: async () => ({ authorization: (await readCredentialOf(ctx, config)).authorization }),
    readCandidates: async ({ preferredAccountId = '' } = {}) => {
      const pool = await readPoolOf(ctx, config)
      return selectChatCandidates(pool, {
        preferredAccountId,
        isBusy: isAccountBusy,
        balanceOf: (auth) => creditReader.peekBalance(auth),
      })
    },
    autoFailover: () => effectiveAutoFailover(config),
    webSearchEnabled: () => effectiveWebSearch(config),
    onAccountFailure: (candidate, error) => {
      const auth = candidate?.authorization
      if (!auth) return
      if (error?.code === 'AUTH' || error?.code === 'QUOTA_EXHAUSTED' || error?.code === 'RATE_LIMIT') {
        try { creditReader.invalidate(auth) } catch { /* ignore */ }
      }
      if (error?.code === 'AUTH') {
        try { forgetAccount(auth) } catch { /* ignore */ }
      }
    },
    enabledModels: () => effectiveEnabledModels(config),
    visionOf: (code, name) => effectiveVision(code, name, config),
    attachments: attachments
      ? {
        readImageRequest: (ref, target, signal) => attachments.readImageRequest(ref, target, signal),
        readFileStream: (ref, signal) => attachments.readFileStream(ref, signal),
        fileHostPath: (ref) => attachments.fileHostPath(ref),
      }
      : undefined,
  })

  // The registration disposes with this fiber, so no extra effect is needed: a
  // credential change does not alter the route, only what the route reads.
  ctx.llm.registerAdapter([PROVIDER_ID], adapter)

  // 移动云盘 Agent 工具：可随时在设置页开启/关闭，注册器动态挂载与卸载。
  const driveToolDefinitions = createDriveTools({
    readAuthorization: async () => (await readDriveAccountOf(ctx, config)).authorization,
    getPolicy: () => driveStateOf(config),
  })
  let activeToolsService = null
  let registeredDriveDisposers = []
  const disposeDriveTools = () => {
    const disposers = registeredDriveDisposers
    registeredDriveDisposers = []
    for (const dispose of disposers) {
      try { dispose() } catch { /* 卸载阶段静默清理 */ }
    }
  }
  const syncDriveTools = () => {
    if (!activeToolsService || typeof activeToolsService.register !== 'function') return
    const shouldEnable = driveStateOf(config).enabled
    if (!shouldEnable) {
      disposeDriveTools()
      return
    }
    if (registeredDriveDisposers.length > 0) return
    for (const tool of driveToolDefinitions) {
      const dispose = activeToolsService.register(tool)
      if (typeof dispose === 'function') registeredDriveDisposers.push(dispose)
    }
  }

  ctx.inject(['tools'], (toolable) => {
    if (typeof toolable.tools?.register !== 'function') return
    toolable.effect(() => {
      activeToolsService = toolable.tools
      syncDriveTools()
      return () => {
        disposeDriveTools()
        if (activeToolsService === toolable.tools) activeToolsService = null
      }
    })
  })

  // Joining the configurable-provider directory is what gives this route a row
  // in the Models page: the row renders the standard API-key field, and that
  // field writes the reference this adapter reads.
  ctx.effect(() => ctx.llm.registerConfigurableProviders([{
    provider: PROVIDER_ID,
    displayName,
    settingsNs: ctx.fiber.entry?.options.id ?? name,
    settingsPath: ['account'],
    defaultBaseURL: 'https://ai.yun.139.com',
  }]))

  // The settings page's one action: open a browser sign-in window.
  //
  // `POST` starts an attempt and answers at once, because a sign-in waits for a
  // human. `GET` reports the last attempt, so a page that was reloaded while a
  // window was open still shows what happened.
  let signInState = { ...SIGN_IN_IDLE }
  let signInRunning = false
  // One controller per attempt. It exists so an unload can close a window that
  // is still waiting for a human: without it, disabling or reloading the plugin
  // leaves a browser running with no owner and never removes its temp profile.
  let signInAbort

  ctx.inject(['connection'], (connected) => {
    const registry = connected.connection?.fetch
    if (typeof registry?.register !== 'function') return

    connected.effect(() => {
      const unregister = registry.register({
        path: SIGN_IN_ROUTE,
        methods: ['GET', 'POST'],
        requestBody: 'buffered',
        fetch: async (request) => {
          const reply = (status, body) => new Response(JSON.stringify(body), {
            status,
            headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
          })

          if (request.method === 'GET') return reply(200, signInState)

          if (signInRunning) {
            return reply(409, { ...signInState, error: '登录窗口已经开着了，先完成或关掉它' })
          }
          if (!config.allowBrowserLogin) {
            return reply(403, { phase: 'idle', account: '', reason: '这个配置关掉了浏览器登录' })
          }
          const available = browserLoginAvailable()
          if (!available.ok) {
            return reply(503, { phase: 'idle', account: '', reason: available.reason })
          }

          const startBody = await readJsonBody(request)
          const signMode = startBody?.mode === 'add' ? 'add' : 'primary'
          const signTargetId = typeof startBody?.targetAccountId === 'string' ? startBody.targetAccountId.trim() : PRIMARY_ACCOUNT_ID
          const signLabel = typeof startBody?.label === 'string' ? startBody.label.trim().slice(0, 64) : ''

          signInRunning = true
          signInState = { phase: 'waiting', account: '', reason: '' }
          const controller = new AbortController()
          signInAbort = controller
          // Deliberately not awaited: the window stays open until the user signs
          // in, and the page polls instead of blocking on one request.
          void startBrowserLogin({
            timeoutMs: 300_000,
            intervalMs: 1500,
            signal: controller.signal,
            verify: async (base64) => {
              await ensureUserId({ authorization: `Basic ${base64}`, signal: controller.signal })
              return { ok: true }
            },
          }).then(async (result) => {
            if (!result.ok) {
              signInState = { phase: 'failed', account: '', reason: result.reason }
              return
            }
            // Stored before `done` is published: a page that reacts by re-reading
            // the credential must not see the pre-sign-in state.
            if (signMode === 'add' || (signTargetId && signTargetId !== PRIMARY_ACCOUNT_ID)) {
              await writePoolAccountCredential(ctx, config, {
                mode: signMode,
                targetAccountId: signTargetId,
                label: signLabel,
                credential: { base64: result.base64 },
              })
            } else {
              await writeCredential(ctx, config, { base64: result.base64 })
            }
            signInState = {
              phase: 'done',
              account: maskPhone(result.account) || '',
              reason: '',
              method: result.method,
            }
          }).catch((error) => {
            signInState = { phase: 'failed', account: '', reason: String(error?.message ?? error) }
          }).finally(() => {
            signInRunning = false
            if (signInAbort === controller) signInAbort = undefined
          })

          return reply(202, signInState)
        },
      })

      return () => {
        // Closing the window is part of unloading, not an afterthought: the
        // attempt is owned by this fiber and must not outlive it.
        signInAbort?.abort('plugin-unloaded')
        signInAbort = undefined
        signInRunning = false
        signInState = { ...SIGN_IN_IDLE }
        return unregister()
      }
    })
  })

  // 状态、开关与模型白名单三条路由，供对话底部额度条与设置卡片使用。
  // 与登录路由同一套 connection.fetch 通道：同源 fetch + 页面 cookie 即可到达。
  ctx.inject(['connection'], (connected) => {
    const registry = connected.connection?.fetch
    if (typeof registry?.register !== 'function') return

    connected.effect(() => registry.register({
      path: STATUS_ROUTE,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: async (request) => {
        const force = new URL(request.url, 'http://localhost').searchParams.get('force') === '1'
        try {
          return jsonResponse(200, await buildStatus(ctx, config, { force }))
        } catch (error) {
          return jsonResponse(500, { error: String(error?.message ?? error) })
        }
      },
    }))

    connected.effect(() => registry.register({
      path: DOCK_ROUTE,
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        if (request.method === 'GET') {
          return jsonResponse(200, { dock: dockStateOf(config), writable: true })
        }
        if (request.method !== 'POST') return jsonResponse(405, { error: 'method not allowed' })
        const body = await readJsonBody(request)
        const patch = {}
        if (typeof body.credits === 'boolean') patch.showCreditDock = body.credits
        if (typeof body.modelDetail === 'boolean') patch.showModelDetail = body.modelDetail
        if (!Object.keys(patch).length) return jsonResponse(400, { error: 'expected {credits?, modelDetail?}' })
        if (!saveWritablePrefs(patch)) return jsonResponse(403, { error: 'dock-not-writable' })
        const currentDock = dockStateOf(config)
        return jsonResponse(200, {
          dock: {
            credits: patch.showCreditDock ?? currentDock.credits,
            modelDetail: patch.showModelDetail ?? currentDock.modelDetail,
          },
          writable: true,
        })
      },
    }))

    connected.effect(() => registry.register({
      path: ENABLED_MODELS_ROUTE,
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        if (request.method === 'GET') {
          return jsonResponse(200, {
            enabledModels: effectiveEnabledModels(config),
            writable: true,
          })
        }
        if (request.method !== 'POST') return jsonResponse(405, { error: 'method not allowed' })
        const body = await readJsonBody(request)
        if (!Array.isArray(body.enabledModels) || body.enabledModels.some((id) => typeof id !== 'string')) {
          return jsonResponse(400, { error: 'expected {enabledModels: string[]}' })
        }
        if (!saveWritablePrefs({ enabledModels: body.enabledModels })) {
          return jsonResponse(403, { error: 'enabled-models-not-writable' })
        }
        // 通知模型选择器等消费者立即重查 listModels()，保存后无需重启宿主。
        try { ctx.emit('llm/models-updated', PROVIDER_ID) } catch { /* 事件不可用则静默降级 */ }
        return jsonResponse(200, { enabledModels: body.enabledModels, writable: true })
      },
    }))

    connected.effect(() => registry.register({
      path: ACCOUNTS_ROUTE,
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        try {
          const primaryRef = credentialReferenceOf(config)
          if (request.method === 'GET') {
            const pool = await readPoolOf(ctx, config)
            const drive = driveStateOf(config)
            return jsonResponse(200, {
              accounts: pool.filter((a) => a.configured).map((a) => ({
                id: a.id,
                label: a.label || a.masked || a.displayName,
                customLabel: a.label || '',
                masked: a.masked,
                isPrimary: a.isPrimary,
                isDriveDefault: a.id === (drive.defaultAccountId || PRIMARY_ACCOUNT_ID),
                enabled: a.enabled,
                priority: a.priority,
                usable: a.usable,
                expiresAt: a.expiresAt,
                expiry: a.expiry,
                ...(a.error ? { error: a.error } : {}),
              })),
              autoFailover: effectiveAutoFailover(config),
              defaultDriveAccountId: drive.defaultAccountId || PRIMARY_ACCOUNT_ID,
              writable: true,
            })
          }
          if (request.method !== 'POST') return jsonResponse(405, { error: 'method not allowed' })
          const body = await readJsonBody(request)
          const op = String(body?.op ?? '').trim()
          const credentials = ctx.get('credentials')
          if (!credentials) return jsonResponse(503, { error: '当前环境没有凭据服务' })
          const metas = normalizePoolMetas(readPrefs().accounts, primaryRef)

          if (op === 'add') {
            const normalized = normalizeCredential(body.token)
            if (!normalized.ok) return jsonResponse(400, { error: normalized.message })
            if (isExpired(normalized.credential)) {
              return jsonResponse(400, { error: `令牌已在 ${normalized.credential.expiresAt} 过期，请粘贴新令牌` })
            }
            const added = await writePoolAccountCredential(ctx, config, {
              mode: 'add',
              label: body.label,
              credential: normalized.credential,
            })
            try { ctx.emit('llm/models-updated', PROVIDER_ID) } catch { /* ignore */ }
            return jsonResponse(200, { ok: true, accountId: added.accountId, status: await buildStatus(ctx, config) })
          }

          if (op === 'update') {
            const id = String(body.id ?? '').trim()
            const target = metas.find((item) => item.id === id)
            if (!target) return jsonResponse(404, { error: `找不到账号：${id}` })
            if (typeof body.token === 'string' && body.token.trim()) {
              const normalized = normalizeCredential(body.token)
              if (!normalized.ok) return jsonResponse(400, { error: normalized.message })
              if (isExpired(normalized.credential)) {
                return jsonResponse(400, { error: `令牌已在 ${normalized.credential.expiresAt} 过期，请粘贴新令牌` })
              }
              await writePoolAccountCredential(ctx, config, {
                mode: target.isPrimary ? 'primary' : 'update',
                targetAccountId: target.id,
                credential: normalized.credential,
              })
            }
            const nextMetas = metas.map((item) => {
              if (item.id !== id) return item
              return {
                ...item,
                ...(typeof body.label === 'string' ? { label: body.label.trim().slice(0, 64) } : {}),
                ...(typeof body.enabled === 'boolean' ? { enabled: body.enabled } : {}),
              }
            })
            const stored = nextMetas.map(({ id: mid, label, credentialRef: ref, enabled, priority }) => ({
              id: mid, label, credentialRef: ref, enabled, priority,
            }))
            if (!saveWritablePrefs({ accounts: stored })) return jsonResponse(403, { error: 'accounts-not-writable' })
            try { ctx.emit('llm/models-updated', PROVIDER_ID) } catch { /* ignore */ }
            return jsonResponse(200, { ok: true, status: await buildStatus(ctx, config) })
          }

          if (op === 'remove') {
            const id = String(body.id ?? '').trim()
            if (!id || id === PRIMARY_ACCOUNT_ID) {
              return jsonResponse(400, { error: '主账号请使用「退出登录」清除，不能从列表直接删除' })
            }
            const target = metas.find((item) => item.id === id)
            if (!target) return jsonResponse(404, { error: `找不到账号：${id}` })
            try {
              const prevRaw = (await credentials.resolve(target.credentialRef))?.value
              const prevNorm = prevRaw ? normalizeCredential(prevRaw) : null
              if (prevNorm?.ok) {
                creditReader.invalidate(prevNorm.credential.authorization)
                forgetAccount(prevNorm.credential.authorization)
              }
            } catch { /* ignore */ }
            if (typeof credentials.unset === 'function') {
              await credentials.unset(target.credentialRef)
            } else {
              await credentials.set(target.credentialRef, '')
            }
            const remaining = metas
              .filter((item) => item.id !== id)
              .map(({ id: mid, label, credentialRef: ref, enabled }, idx) => ({
                id: mid, label, credentialRef: ref, enabled, priority: idx,
              }))
            const patch = { accounts: remaining }
            if (driveStateOf(config).defaultAccountId === id) patch.defaultDriveAccountId = PRIMARY_ACCOUNT_ID
            if (!saveWritablePrefs(patch)) return jsonResponse(403, { error: 'accounts-not-writable' })
            try { ctx.emit('llm/models-updated', PROVIDER_ID) } catch { /* ignore */ }
            return jsonResponse(200, { ok: true, status: await buildStatus(ctx, config) })
          }

          if (op === 'reorder') {
            const ids = Array.isArray(body.ids) ? body.ids.map((v) => String(v ?? '').trim()).filter(Boolean) : []
            const rank = new Map(ids.map((v, i) => [v, i]))
            const ordered = [...metas]
              .sort((a, b) => (rank.has(a.id) ? rank.get(a.id) : 9999) - (rank.has(b.id) ? rank.get(b.id) : 9999))
              .map(({ id: mid, label, credentialRef: ref, enabled }, idx) => ({
                id: mid, label, credentialRef: ref, enabled, priority: idx,
              }))
            if (!saveWritablePrefs({ accounts: ordered })) return jsonResponse(403, { error: 'accounts-not-writable' })
            return jsonResponse(200, { ok: true, status: await buildStatus(ctx, config) })
          }

          if (op === 'set_drive_default') {
            const id = String(body.id ?? '').trim() || PRIMARY_ACCOUNT_ID
            if (!metas.some((item) => item.id === id)) return jsonResponse(404, { error: `找不到账号：${id}` })
            if (!saveWritablePrefs({ defaultDriveAccountId: id })) return jsonResponse(403, { error: 'accounts-not-writable' })
            return jsonResponse(200, { ok: true, defaultDriveAccountId: id, status: await buildStatus(ctx, config) })
          }

          if (op === 'set_failover') {
            if (typeof body.enabled !== 'boolean') return jsonResponse(400, { error: 'expected {op: "set_failover", enabled: boolean}' })
            if (!saveWritablePrefs({ autoFailover: body.enabled })) return jsonResponse(403, { error: 'accounts-not-writable' })
            return jsonResponse(200, { ok: true, autoFailover: body.enabled })
          }

          return jsonResponse(400, { error: `不支持的账号操作：${op}` })
        } catch (error) {
          return jsonResponse(400, { error: String(error?.message ?? error) })
        }
      },
    }))

    connected.effect(() => registry.register({
      path: CHAT_PREFS_ROUTE,
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        if (request.method === 'GET') {
          return jsonResponse(200, {
            chat: {
              webSearchEnabled: effectiveWebSearch(config),
              autoFailover: effectiveAutoFailover(config),
            },
            writable: true,
          })
        }
        if (request.method !== 'POST') return jsonResponse(405, { error: 'method not allowed' })
        const body = await readJsonBody(request)
        const patch = {}
        if (typeof body.webSearchEnabled === 'boolean') patch.webSearchEnabled = body.webSearchEnabled
        if (typeof body.autoFailover === 'boolean') patch.autoFailover = body.autoFailover
        if (!Object.keys(patch).length) return jsonResponse(400, { error: 'expected {webSearchEnabled?, autoFailover?}' })
        if (!saveWritablePrefs(patch)) return jsonResponse(403, { error: 'chat-prefs-not-writable' })
        return jsonResponse(200, {
          chat: {
            webSearchEnabled: effectiveWebSearch(config),
            autoFailover: effectiveAutoFailover(config),
          },
          writable: true,
        })
      },
    }))

    connected.effect(() => registry.register({
      path: DRIVE_ROUTE,
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        if (request.method === 'GET') {
          return jsonResponse(200, { drive: driveStateOf(config), writable: true })
        }
        if (request.method !== 'POST') return jsonResponse(405, { error: 'method not allowed' })
        const body = await readJsonBody(request)
        const patch = {}
        if (typeof body.enabled === 'boolean') patch.enableDriveTools = body.enabled
        if (typeof body.readOnly === 'boolean') patch.driveReadOnly = body.readOnly
        if (Array.isArray(body.allowedPaths)) {
          try {
            patch.driveAllowedPaths = normalizeAllowedPaths(body.allowedPaths)
          } catch (error) {
            return jsonResponse(400, { error: String(error?.message ?? error) })
          }
        }
        if (typeof body.defaultAccountId === 'string') patch.defaultDriveAccountId = body.defaultAccountId.trim()
        if (!Object.keys(patch).length) return jsonResponse(400, { error: 'expected {enabled?, readOnly?, allowedPaths?, defaultAccountId?}' })
        if (!saveWritablePrefs(patch)) return jsonResponse(403, { error: 'drive-not-writable' })
        syncDriveTools()
        return jsonResponse(200, { drive: driveStateOf(config), writable: true })
      },
    }))

    const driveErrorResponse = (error) => {
      const code = String(error?.code ?? '')
      const status = code === 'MISSING_CREDENTIAL' || code === 'INVALID_CREDENTIAL' || code === 'AUTH'
        ? 401
        : Number.isInteger(error?.status) && error.status >= 400 && error.status < 600
          ? error.status
          : 400
      return jsonResponse(status, { error: String(error?.message ?? error), ...(code ? { code } : {}) })
    }

    const assertPanelWritable = () => {
      if (driveStateOf(config).readOnly) {
        throw Object.assign(new Error('移动云盘当前处于只读保护模式，请在「设置 → 移动云盘 → 云盘」关闭只读保护后再执行写入操作'), { status: 403, code: 'DRIVE_READ_ONLY' })
      }
    }

    connected.effect(() => registry.register({
      path: DRIVE_QUOTA_ROUTE,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: async (request) => {
        try {
          const params = new URL(request.url, 'http://localhost').searchParams
          const requestedAccountId = params.get('accountId') || ''
          const pool = await readPoolOf(ctx, config)
          const drive = driveStateOf(config)
          const chosen = pickDriveAccount(pool, { accountId: requestedAccountId, defaultDriveAccountId: drive.defaultAccountId })
          const quota = await getDiskQuota({ authorization: chosen.authorization })
          const accounts = pool.filter((a) => a.configured).map((a) => ({
            id: a.id,
            label: a.label || a.masked || a.displayName,
            masked: a.masked,
            usable: a.usable,
            isPrimary: a.isPrimary,
            isDriveDefault: a.id === (drive.defaultAccountId || PRIMARY_ACCOUNT_ID),
          }))
          return jsonResponse(200, { quota, drive, accountId: chosen.id, accounts })
        } catch (error) {
          return driveErrorResponse(error)
        }
      },
    }))

    connected.effect(() => registry.register({
      path: DRIVE_LIST_ROUTE,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: async (request) => {
        try {
          const params = new URL(request.url, 'http://localhost').searchParams
          const account = await readDriveAccountOf(ctx, config, params.get('accountId') || '')
          const data = await listDrive({
            authorization: account.authorization,
            path: params.get('path') || undefined,
            fileId: params.get('fileId') || undefined,
            pageCursor: params.get('cursor') || '',
            pageSize: Number(params.get('pageSize')) || 100,
            orderBy: params.get('orderBy') || 'updated_at',
            orderDirection: params.get('orderDirection') || 'DESC',
            signal: request.signal,
          })
          return jsonResponse(200, data)
        } catch (error) {
          return driveErrorResponse(error)
        }
      },
    }))

    connected.effect(() => registry.register({
      path: DRIVE_SEARCH_ROUTE,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: async (request) => {
        try {
          const params = new URL(request.url, 'http://localhost').searchParams
          const account = await readDriveAccountOf(ctx, config, params.get('accountId') || '')
          const data = await searchDrive({
            authorization: account.authorization,
            query: params.get('q') || '',
            path: params.get('path') || '/',
            fileId: params.get('fileId') || undefined,
            maxDepth: params.get('maxDepth')?.trim() ? Number(params.get('maxDepth')) : 4,
            maxResults: Number(params.get('maxResults')) || 60,
            signal: request.signal,
          })
          return jsonResponse(200, data)
        } catch (error) {
          return driveErrorResponse(error)
        }
      },
    }))

    connected.effect(() => registry.register({
      path: DRIVE_LINK_ROUTE,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: async (request) => {
        try {
          const params = new URL(request.url, 'http://localhost').searchParams
          const account = await readDriveAccountOf(ctx, config, params.get('accountId') || '')
          const data = await getDownloadUrl({
            authorization: account.authorization,
            fileId: params.get('fileId') || undefined,
            path: params.get('path') || undefined,
          })
          return jsonResponse(200, data)
        } catch (error) {
          return driveErrorResponse(error)
        }
      },
    }))

    connected.effect(() => registry.register({
      path: DRIVE_PREVIEW_ROUTE,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: async (request) => {
        try {
          const params = new URL(request.url, 'http://localhost').searchParams
          const accountId = params.get('accountId') || ''
          const fileId = params.get('fileId') || ''
          const path = params.get('path') || ''
          const name = params.get('name') || ''
          const mode = params.get('mode') || 'json'
          const account = await readDriveAccountOf(ctx, config, accountId)
          const kindInfo = classifyPreviewFile(name || path)
          if (mode === 'raw') {
            if (kindInfo.kind !== 'image') return jsonResponse(415, { error: '该文件不支持以图片方式在线预览' })
            const data = await readDrivePreview({
              authorization: account.authorization,
              fileId: fileId || undefined,
              path: path || undefined,
              name,
              signal: request.signal,
            })
            return new Response(data.buffer, {
              status: 200,
              headers: {
                'content-type': data.mediaType || 'application/octet-stream',
                'cache-control': 'no-store',
                'x-content-type-options': 'nosniff',
                'content-security-policy': "default-src 'none'",
              },
            })
          }
          if (kindInfo.kind === 'image') {
            const q = new URLSearchParams({ mode: 'raw', name })
            if (fileId) q.set('fileId', fileId)
            if (path) q.set('path', path)
            if (accountId) q.set('accountId', accountId)
            return jsonResponse(200, {
              kind: 'image',
              fileId,
              name,
              mediaType: kindInfo.mediaType,
              rawUrl: `${DRIVE_PREVIEW_ROUTE}?${q}`,
            })
          }
          const data = await readDrivePreview({
            authorization: account.authorization,
            fileId: fileId || undefined,
            path: path || undefined,
            name,
            signal: request.signal,
          })
          return jsonResponse(200, data)
        } catch (error) {
          return driveErrorResponse(error)
        }
      },
    }))

    connected.effect(() => registry.register({
      path: DRIVE_CLEANUP_ROUTE,
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        try {
          if (request.method === 'GET') {
            const params = new URL(request.url, 'http://localhost').searchParams
            const account = await readDriveAccountOf(ctx, config, params.get('accountId') || '')
            const olderThanDays = Number(params.get('olderThanDays')) || 0
            const summary = await cleanupChatAttachments({
              authorization: account.authorization,
              olderThanDays,
              dryRun: true,
              signal: request.signal,
            })
            return jsonResponse(200, summary)
          }
          if (request.method !== 'POST') return jsonResponse(405, { error: 'method not allowed' })
          assertPanelWritable()
          const body = await readJsonBody(request)
          const account = await readDriveAccountOf(ctx, config, body?.accountId || '')
          const summary = await cleanupChatAttachments({
            authorization: account.authorization,
            olderThanDays: Number(body?.olderThanDays) || 0,
            dryRun: false,
            signal: request.signal,
          })
          return jsonResponse(200, summary)
        } catch (error) {
          return driveErrorResponse(error)
        }
      },
    }))

    connected.effect(() => registry.register({
      path: DRIVE_TRASH_ROUTE,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: async (request) => {
        try {
          const params = new URL(request.url, 'http://localhost').searchParams
          const account = await readDriveAccountOf(ctx, config, params.get('accountId') || '')
          const data = await listRecycleBin({
            authorization: account.authorization,
            pageCursor: params.get('cursor') || '',
            pageSize: Number(params.get('pageSize')) || 100,
            signal: request.signal,
          })
          return jsonResponse(200, data)
        } catch (error) {
          return driveErrorResponse(error)
        }
      },
    }))

    connected.effect(() => registry.register({
      path: DRIVE_SHARES_ROUTE,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: async (request) => {
        try {
          const params = new URL(request.url, 'http://localhost').searchParams
          const account = await readDriveAccountOf(ctx, config, params.get('accountId') || '')
          const data = await listShareLinks({
            authorization: account.authorization,
            kind: params.get('kind') === 'received' ? 'received' : 'sent',
            start: Number(params.get('start')) || 1,
            end: Number(params.get('end')) || 100,
            signal: request.signal,
          })
          return jsonResponse(200, data)
        } catch (error) {
          return driveErrorResponse(error)
        }
      },
    }))

    connected.effect(() => registry.register({
      path: DRIVE_ACTION_ROUTE,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        try {
          assertPanelWritable()
          const body = await readJsonBody(request)
          const account = await readDriveAccountOf(ctx, config, body?.accountId || '')
          const op = String(body?.op ?? '').trim()
          const authorization = account.authorization
          if (op === 'mkdir') {
            return jsonResponse(200, await createDriveFolder({
              authorization,
              name: body.name,
              parentPath: body.parentPath,
              parentFileId: body.parentFileId,
              renameMode: body.renameMode,
            }))
          }
          if (op === 'rename') {
            return jsonResponse(200, await renameDriveItem({
              authorization,
              fileId: body.fileId,
              path: body.path,
              newName: body.name,
            }))
          }
          if (op === 'move') {
            return jsonResponse(200, await moveDriveItems({
              authorization,
              fileIds: body.fileIds,
              paths: body.paths,
              toParentFileId: body.toParentFileId,
              toParentPath: body.toParentPath,
            }))
          }
          if (op === 'copy') {
            return jsonResponse(200, await copyDriveItems({
              authorization,
              fileIds: body.fileIds,
              paths: body.paths,
              toParentFileId: body.toParentFileId,
              toParentPath: body.toParentPath,
            }))
          }
          if (op === 'trash') {
            return jsonResponse(200, await trashDriveItems({
              authorization,
              fileIds: body.fileIds,
              paths: body.paths,
            }))
          }
          if (op === 'restore') {
            return jsonResponse(200, await restoreRecycleBinItems({
              authorization,
              fileIds: body.fileIds,
            }))
          }
          if (op === 'share_create') {
            return jsonResponse(200, await createShareLink({
              authorization,
              paths: body.paths,
              fileIds: body.fileIds,
              folderIds: body.folderIds,
              name: body.name,
              encrypted: body.encrypted !== false,
              expiresDays: body.expiresDays ?? 7,
            }))
          }
          if (op === 'share_cancel') {
            return jsonResponse(200, await cancelShareLinks({
              authorization,
              linkIds: body.linkIds,
            }))
          }
          return jsonResponse(400, { error: `不支持的云盘操作：${op}` })
        } catch (error) {
          return driveErrorResponse(error)
        }
      },
    }))

    connected.effect(() => registry.register({
      path: DRIVE_UPLOAD_ROUTE,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        try {
          assertPanelWritable()
          const contentType = String(request.headers?.get?.('content-type') || '').toLowerCase()
          const declaredLen = Number(request.headers?.get?.('content-length') || 0)
          const rawCeiling = contentType.includes('application/json')
            ? Math.ceil(MAX_BROWSER_UPLOAD_BYTES * 1.4) + 65536
            : MAX_BROWSER_UPLOAD_BYTES
          if (Number.isFinite(declaredLen) && declaredLen > rawCeiling) {
            return jsonResponse(413, { error: `单次直传上限为 ${formatBytes(MAX_BROWSER_UPLOAD_BYTES)}，更大文件请使用分片上传接口` })
          }
          let data
          let fileName = ''
          let parentFileId = ''
          let remoteDir = '/'
          let renameMode = 'auto_rename'
          let accountId = ''
          if (contentType.includes('application/json')) {
            const body = await readJsonBody(request)
            fileName = String(body.fileName ?? '').trim()
            parentFileId = String(body.parentFileId ?? '').trim()
            remoteDir = String(body.remoteDir ?? '/').trim() || '/'
            renameMode = String(body.renameMode ?? 'auto_rename').trim() || 'auto_rename'
            accountId = String(body.accountId ?? '').trim()
            data = Buffer.from(String(body.base64 ?? ''), 'base64')
          } else {
            const decodeHeader = (key) => {
              const raw = request.headers?.get?.(key)
              if (!raw) return ''
              try { return decodeURIComponent(raw) } catch { return String(raw) }
            }
            fileName = decodeHeader('x-mcloud-filename')
            parentFileId = decodeHeader('x-mcloud-parent-id')
            remoteDir = decodeHeader('x-mcloud-remote-dir') || '/'
            renameMode = decodeHeader('x-mcloud-rename-mode') || 'auto_rename'
            accountId = decodeHeader('x-mcloud-account-id')
            data = Buffer.from(await request.arrayBuffer())
          }
          if (data.length > MAX_BROWSER_UPLOAD_BYTES) {
            return jsonResponse(413, { error: `单次直传上限为 ${formatBytes(MAX_BROWSER_UPLOAD_BYTES)}，更大文件请使用分片上传接口` })
          }
          const account = await readDriveAccountOf(ctx, config, accountId)
          const uploaded = await uploadDriveBuffer({
            authorization: account.authorization,
            signal: request.signal,
            data,
            fileName,
            parentFileId: parentFileId || undefined,
            remoteDir,
            renameMode,
          })
          return jsonResponse(200, uploaded)
        } catch (error) {
          return driveErrorResponse(error)
        }
      },
    }))

    // 面板大文件分片流式上传（单分片 <= 8 MB，单文件最高 512 MB），落盘临时文件后走 uploadDriveFile（支持秒传与 100 MB 云端分片）。
    const uploadSessions = new Map()
    const cleanupUploadSession = async (sessionId) => {
      const session = uploadSessions.get(sessionId)
      if (!session) return
      uploadSessions.delete(sessionId)
      try { await session.handle?.close?.() } catch { /* ignore */ }
      session.handle = null
      if (session.dir) {
        try { await fsRm(session.dir, { recursive: true, force: true }) } catch { /* ignore */ }
      }
    }
    const pruneExpiredSessions = async () => {
      const now = Date.now()
      for (const [id, session] of [...uploadSessions.entries()]) {
        if (now - session.touchedAt > UPLOAD_SESSION_TTL_MS) {
          await cleanupUploadSession(id)
        }
      }
    }

    connected.effect(() => {
      const unregInit = registry.register({
        path: DRIVE_UPLOAD_INIT_ROUTE,
        methods: ['POST'],
        requestBody: 'buffered',
        fetch: async (request) => {
          try {
            assertPanelWritable()
            await pruneExpiredSessions()
            if (uploadSessions.size >= MAX_ACTIVE_UPLOAD_SESSIONS) {
              return jsonResponse(429, { error: '同时进行的面板上传任务过多，请稍后再试' })
            }
            const body = await readJsonBody(request)
            const fileName = String(body?.fileName ?? '').trim()
            const size = Number(body?.size)
            if (!fileName || fileName.includes('/') || fileName.includes('\\')) {
              return jsonResponse(400, { error: '文件名不合法' })
            }
            if (!Number.isSafeInteger(size) || size <= 0) {
              return jsonResponse(400, { error: '文件大小必须为正整数（空文件无法上传）' })
            }
            if (size > MAX_PANEL_CHUNKED_UPLOAD_BYTES) {
              return jsonResponse(413, { error: `面板分片上传上限为 ${formatBytes(MAX_PANEL_CHUNKED_UPLOAD_BYTES)}，更大文件请让 AI 调用 mcloud_drive_upload 从本机磁盘直传` })
            }
            const account = await readDriveAccountOf(ctx, config, String(body?.accountId ?? '').trim())
            const dir = await mkdtemp(join(tmpdir(), 'mcloud-up-'))
            const tempPath = join(dir, 'payload.bin')
            let handle = null
            try {
              handle = await fsOpen(tempPath, 'wx', 0o600)
            } catch (error) {
              await fsRm(dir, { recursive: true, force: true }).catch(() => {})
              throw error
            }
            const uploadId = randomBytes(12).toString('hex')
            uploadSessions.set(uploadId, {
              uploadId,
              dir,
              tempPath,
              handle,
              fileName,
              size,
              received: 0,
              expectedIndex: 0,
              parentFileId: String(body?.parentFileId ?? '').trim(),
              remoteDir: String(body?.remoteDir ?? '/').trim() || '/',
              renameMode: String(body?.renameMode ?? 'auto_rename').trim() || 'auto_rename',
              accountId: account.id,
              touchedAt: Date.now(),
              finalizing: false,
            })
            return jsonResponse(200, { uploadId, chunkSize: MAX_PANEL_CHUNK_BYTES, maxSize: MAX_PANEL_CHUNKED_UPLOAD_BYTES })
          } catch (error) {
            return driveErrorResponse(error)
          }
        },
      })

      const unregChunk = registry.register({
        path: DRIVE_UPLOAD_CHUNK_ROUTE,
        methods: ['POST'],
        requestBody: 'buffered',
        fetch: async (request) => {
          try {
            assertPanelWritable()
            const uploadId = String(request.headers?.get?.('x-mcloud-upload-id') || '').trim()
            const chunkIndex = Number(request.headers?.get?.('x-mcloud-chunk-index'))
            const session = uploadSessions.get(uploadId)
            if (!session || session.finalizing) return jsonResponse(404, { error: '上传会话不存在或已结束' })
            if (!Number.isInteger(chunkIndex) || chunkIndex !== session.expectedIndex) {
              return jsonResponse(409, { error: `分片序号不匹配：预期 ${session.expectedIndex}，实际 ${chunkIndex}` })
            }
            const chunk = Buffer.from(await request.arrayBuffer())
            if (!chunk.length || chunk.length > MAX_PANEL_CHUNK_BYTES) {
              return jsonResponse(413, { error: `分片大小异常（单分片上限 ${formatBytes(MAX_PANEL_CHUNK_BYTES)}）` })
            }
            if (session.received + chunk.length > session.size) {
              await cleanupUploadSession(uploadId)
              return jsonResponse(400, { error: '接收字节数超出声明文件大小，已中止本次上传' })
            }
            let offset = 0
            while (offset < chunk.length) {
              const { bytesWritten } = await session.handle.write(chunk, offset, chunk.length - offset, session.received + offset)
              if (!Number.isInteger(bytesWritten) || bytesWritten <= 0) throw new Error('写入临时上传分片失败')
              offset += bytesWritten
            }
            session.received += chunk.length
            session.expectedIndex += 1
            session.touchedAt = Date.now()
            return jsonResponse(200, { uploadId, received: session.received, total: session.size, nextIndex: session.expectedIndex })
          } catch (error) {
            return driveErrorResponse(error)
          }
        },
      })

      const unregFinish = registry.register({
        path: DRIVE_UPLOAD_FINISH_ROUTE,
        methods: ['POST'],
        requestBody: 'buffered',
        fetch: async (request) => {
          let uploadId = ''
          try {
            assertPanelWritable()
            const body = await readJsonBody(request)
            uploadId = String(body?.uploadId ?? '').trim()
            const session = uploadSessions.get(uploadId)
            if (!session || session.finalizing) return jsonResponse(404, { error: '上传会话不存在或已在完成中' })
            if (session.received !== session.size) {
              await cleanupUploadSession(uploadId)
              return jsonResponse(400, { error: `上传数据不完整：预期 ${session.size} 字节，已接收 ${session.received} 字节` })
            }
            session.finalizing = true
            await session.handle.sync().catch(() => {})
            await session.handle.close()
            session.handle = null
            const account = await readDriveAccountOf(ctx, config, session.accountId)
            const uploaded = await uploadDriveFile({
              authorization: account.authorization,
              localPath: session.tempPath,
              parentFileId: session.parentFileId || undefined,
              remoteDir: session.remoteDir,
              remoteName: session.fileName,
              renameMode: session.renameMode,
              signal: request.signal,
            })
            return jsonResponse(200, uploaded)
          } catch (error) {
            return driveErrorResponse(error)
          } finally {
            if (uploadId) await cleanupUploadSession(uploadId)
          }
        },
      })

      const unregAbort = registry.register({
        path: DRIVE_UPLOAD_ABORT_ROUTE,
        methods: ['POST'],
        requestBody: 'buffered',
        fetch: async (request) => {
          const body = await readJsonBody(request)
          const uploadId = String(body?.uploadId ?? '').trim()
          if (uploadId) await cleanupUploadSession(uploadId)
          return jsonResponse(200, { ok: true })
        },
      })

      return () => {
        for (const id of [...uploadSessions.keys()]) void cleanupUploadSession(id)
        unregInit?.()
        unregChunk?.()
        unregFinish?.()
        unregAbort?.()
      }
    })
  })

  ctx.inject(['commands'], (commandable) => {
    commandable.commands.register({
      name: 'mcloud-login',
      description: '移动云盘灵犀：打开浏览器登录窗口。直接运行出手机号表单，加 qr 出二维码',
      input: { hint: 'qr 或 phone（可省略）' },
      handler: async (invocation) => {
        if (!config.allowBrowserLogin) {
          return { kind: 'error', text: '这个配置关掉了浏览器登录；改用 Settings → 移动云盘里粘贴 Basic 令牌' }
        }
        const available = browserLoginAvailable()
        if (!available.ok) {
          return { kind: 'error', text: `${available.reason}。可以在 Settings → 移动云盘里粘贴一条 Basic 令牌。` }
        }
        // The argument chooses which tab to open; no argument keeps the
        // phone form, because typing a number is what most people do.
        const requested = String(invocation?.rawInput ?? '').trim().toLowerCase()
        const method = /^(qr|扫码|二维码)$/.test(requested) ? SIGN_IN_METHOD.qr : SIGN_IN_METHOD.phone
        try {
          const result = await startBrowserLogin({
            timeoutMs: 300_000,
            intervalMs: 1500,
            method,
            // Reported as the form appears, so the user is told what to do
            // rather than left guessing whether the window is ready.
            onFormReady: ({ method: shown }) => {
              commandable.logger?.info?.(`mcloud-lingxi: 登录窗口已打开（${shown}）`)
            },
            verify: async (base64) => {
              await ensureUserId({ authorization: `Basic ${base64}`, signal: invocation.signal })
              return { ok: true }
            },
            signal: invocation.signal,
          })
          if (!result.ok) return { kind: 'error', text: result.reason }
          await writeCredential(ctx, config, { base64: result.base64 })
          const how = result.method === SIGN_IN_METHOD.qr ? '扫码' : '短信验证码'
          return {
            kind: 'success',
            text: `登录成功（${how}）：${maskPhone(result.account) || '云盘账号'}。现在可以在模型选择器里选灵犀的模型了。`,
          }
        } catch (error) {
          return { kind: 'error', text: String(error?.message ?? error) }
        }
      },
    })

    commandable.commands.register({
      name: 'mcloud',
      description: '移动云盘灵犀：查看账号池状态、令牌有效期预警、可用模型与剩余额度',
      handler: async () => {
        try {
          const status = await describeAccount(ctx, config)
          const formatExpiryNote = (expiry) => {
            if (!expiry || expiry.status === 'unknown') return ''
            if (expiry.status === 'expired') return ' ⚠️ 令牌已过期'
            if (expiry.status === 'expiring') return ` ⚠️ 将在 ${expiry.remainingDays} 天内过期`
            return `（剩余约 ${expiry.remainingDays} 天）`
          }
          const lines = []
          if (status.accounts.length > 1) {
            lines.push(`账号池：共 ${status.accounts.length} 个（故障转移：${status.autoFailover ? '开启' : '关闭'}）`)
            if (status.totalBalance) lines.push(`启用账号总剩余 Token：${status.totalBalance}`)
            for (const acc of status.accounts) {
              const stateTag = !acc.enabled ? ' [已停用]' : !acc.usable ? ' [不可用]' : ''
              const balText = acc.balance ? ` · 剩余 ${acc.balance}` : ''
              const expText = formatExpiryNote(acc.expiry)
              lines.push(`- ${acc.label}${stateTag}${balText}${expText}`)
            }
          } else {
            lines.push(`账号：${status.account || '未知'}`)
            if (status.balance) lines.push(`本月剩余 Token：${status.balance}（共 ${status.granted}）`)
            if (status.expiresAt) lines.push(`令牌有效期至：${status.expiresAt}${formatExpiryNote(status.expiry)}`)
          }
          lines.push(`可用模型：${status.models} 个（${status.modelNames.slice(0, 6).join('、')}${status.models > 6 ? ' …' : ''}）`)
          lines.push(`联网搜索：${status.webSearchEnabled ? '开启' : '关闭'}`)
          return { kind: 'success', text: lines.join('\n') }
        } catch (error) {
          return { kind: 'error', text: String(error?.message ?? error) }
        }
      },
    })

    commandable.commands.register({
      name: 'mcloud-ls',
      description: '移动云盘：查看目录、空间容量、分享列表或回收站（如 /mcloud-ls、/mcloud-ls /AI空间、/mcloud-ls quota、/mcloud-ls shares、/mcloud-ls trash）',
      input: { hint: '云盘路径（默认 /）、quota、shares 或 trash' },
      handler: async (invocation) => {
        try {
          const credential = await readDriveAccountOf(ctx, config)
          const rawArg = String(invocation?.rawInput ?? '').trim()
          if (/^(quota|容量|空间)$/i.test(rawArg)) {
            const quota = await getDiskQuota({ authorization: credential.authorization, signal: invocation?.signal })
            return {
              kind: 'success',
              text: `移动云盘空间：已用 ${quota.usedText} / 总计 ${quota.totalText}（剩余 ${quota.freeText}，已用 ${quota.usedPercent}%）`,
            }
          }
          if (/^(trash|recycle|回收站)$/i.test(rawArg)) {
            const trash = await listRecycleBin({ authorization: credential.authorization, pageSize: 50, signal: invocation?.signal })
            const header = [`移动云盘回收站（共 ${trash.items.length}${trash.nextPageCursor ? '+' : ''} 项）`]
            if (!trash.items.length) return { kind: 'success', text: `${header[0]}\n（回收站为空）` }
            const lines = trash.items.slice(0, 50).map((item) => {
              const tag = item.type === 'folder' ? '[目录]' : `[文件 ${formatBytes(item.size)}]`
              const remain = item.remainingDays !== null ? ` · 剩 ${item.remainingDays} 天` : ''
              return `${tag} ${item.name}${remain}  (id: ${item.fileId})`
            })
            return { kind: 'success', text: [...header, '', ...lines].join('\n') }
          }
          if (/^(shares?|分享)$/i.test(rawArg)) {
            const shares = await listShareLinks({ authorization: credential.authorization, kind: 'sent', start: 1, end: 50, signal: invocation?.signal })
            const header = [`移动云盘我的分享（共 ${shares.count || shares.items.length} 条）`]
            if (!shares.items.length) return { kind: 'success', text: `${header[0]}\n（暂无发出的分享）` }
            const lines = shares.items.slice(0, 50).map((item) => {
              const code = item.passwd ? ` 提取码: ${item.passwd}` : ''
              const state = item.invalid ? ' [已失效]' : ''
              return `• ${item.name || item.linkId}${state}  ${item.url}${code}  (id: ${item.linkId})`
            })
            return { kind: 'success', text: [...header, '', ...lines].join('\n') }
          }
          const targetPath = rawArg || '/'
          const [listed, quota] = await Promise.all([
            listDrive({ authorization: credential.authorization, path: targetPath, pageSize: 50, signal: invocation?.signal }),
            targetPath === '/'
              ? getDiskQuota({ authorization: credential.authorization, signal: invocation?.signal }).catch(() => null)
              : Promise.resolve(null),
          ])
          const header = [`移动云盘目录：${listed.folder.path || targetPath}（共 ${listed.items.length}${listed.nextPageCursor ? '+' : ''} 项）`]
          if (quota) {
            header.push(`空间：已用 ${quota.usedText} / ${quota.totalText}（剩余 ${quota.freeText}）`)
          }
          if (!listed.items.length) {
            header.push('（空目录）')
            return { kind: 'success', text: header.join('\n') }
          }
          const lines = listed.items.slice(0, 50).map((item) => {
            if (item.type === 'folder') return `[目录] ${item.name}/  (id: ${item.fileId})`
            return `[文件] ${item.name}  (${formatBytes(item.size)}, id: ${item.fileId})`
          })
          if (listed.nextPageCursor) lines.push('… 还有更多条目，可让 AI 调用 mcloud_drive_browse 翻页查看。')
          return { kind: 'success', text: [...header, '', ...lines].join('\n') }
        } catch (error) {
          return { kind: 'error', text: String(error?.message ?? error) }
        }
      },
    })
  })
}

/** The provider route this bundle owns. */
export const providerId = PROVIDER_ID
