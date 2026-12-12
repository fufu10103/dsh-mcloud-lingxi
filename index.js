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

import z from '@deepseek-ai/schemastery'
import { credentialRef } from '@deepseek-ai/dsh-credentials'

import { MCloudAdapter, PROVIDER_ID } from './src/adapter.js'
import { accountLabel, isExpired, maskPhone, normalizeCredential } from './src/credential.js'
import { formatTokens } from './src/format.js'
import { accountModels, ensureUserId } from './src/account.js'
import { browserLoginAvailable, SIGN_IN_METHOD, startBrowserLogin } from './src/login.js'
import { readTokenBenefit } from './src/wire.js'
import { createCreditReader } from './src/credits.js'
import { readPrefs, writePrefs } from './src/prefs.js'
import { looksMultimodal } from './src/vision.js'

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
  await credentials.set(credentialReferenceOf(config), credential.base64)
  // 令牌换了，额度缓存必须作废，否则会继续显示旧账号的额度直到 TTL 过期。
  try {
    creditReader.invalidate(credential.authorization || `Basic ${credential.base64}`)
  } catch { /* 缓存里没有也无所谓 */ }
}

/** 有效显示开关：偏好文件优先，缺省回落 Config。 */
function dockStateOf(config) {
  const prefs = readPrefs()
  const credits = typeof prefs.showCreditDock === 'boolean' ? prefs.showCreditDock : config?.showCreditDock !== false
  const modelDetail = typeof prefs.showModelDetail === 'boolean' ? prefs.showModelDetail : config?.showModelDetail !== false
  return { credits, modelDetail }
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
 * 组装状态接口的返回体。
 *
 * 未登录/凭据问题一律降级成 signedIn:false（HTTP 仍 200），让底部额度条显示
 * 「未登录」而不是整条消失；额度拉取失败只写 creditsError，不影响登录态与模型。
 */
async function buildStatus(ctx, config, { force = false } = {}) {
  const dock = dockStateOf(config)
  const writable = true
  try {
    const credential = await readCredentialOf(ctx, config)
    const account = maskPhone(credential.account) || accountLabel(credential)
    const userId = await ensureUserId({ authorization: credential.authorization })
    const models = await accountModels({ authorization: credential.authorization }).catch(() => [])
    let credits
    let creditsError
    try {
      credits = await creditReader.read({ authorization: credential.authorization, userId, force })
    } catch (error) {
      creditsError = String(error?.message ?? error)
    }
    const entry = {
      id: account || 'account',
      label: account || '云盘账号',
      ...(credits === undefined ? {} : { credits }),
      ...(creditsError === undefined ? {} : { creditsError }),
    }
    return {
      signedIn: true,
      account,
      expiresAt: credential.expiresAt ?? null,
      ...(credits === undefined ? {} : { credits }),
      ...(creditsError === undefined ? {} : { creditsError }),
      accounts: [entry],
      models: modelEntriesOf(models, config),
      dock,
      writable,
    }
  } catch (error) {
    return {
      signedIn: false,
      reason: String(error?.message ?? error),
      accounts: [],
      models: [],
      dock,
      writable,
    }
  }
}

/** Read the account's state for status text. */
async function describeAccount(ctx, config) {
  const credential = await readCredentialOf(ctx, config)
  const userId = await ensureUserId({ authorization: credential.authorization })
  const [models, benefit] = await Promise.all([
    accountModels({ authorization: credential.authorization }).catch(() => []),
    readTokenBenefit({ authorization: credential.authorization, userId }).catch(() => null),
  ])
  const chatModels = models.filter((model) => model.kind === 'chat')
  return {
    account: maskPhone(credential.account) || accountLabel(credential),
    expiresAt: credential.expiresAt,
    models: chatModels.length,
    modelNames: chatModels.map((model) => model.name || model.code),
    balance: benefit ? formatTokens(benefit.balance) : '',
    granted: benefit ? formatTokens(benefit.granted) : '',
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
            await writeCredential(ctx, config, { base64: result.base64 })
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
      description: '移动云盘灵犀：查看登录状态、可用模型与剩余额度',
      handler: async () => {
        try {
          const status = await describeAccount(ctx, config)
          const lines = [
            `账号：${status.account || '未知'}`,
            `可用模型：${status.models} 个（${status.modelNames.slice(0, 6).join('、')}${status.models > 6 ? ' …' : ''}）`,
          ]
          if (status.balance) lines.push(`本月剩余 Token：${status.balance}（共 ${status.granted}）`)
          if (status.expiresAt) lines.push(`令牌有效期至：${status.expiresAt}`)
          return { kind: 'success', text: lines.join('\n') }
        } catch (error) {
          return { kind: 'error', text: String(error?.message ?? error) }
        }
      },
    })
  })
}

/** The provider route this bundle owns. */
export const providerId = PROVIDER_ID
