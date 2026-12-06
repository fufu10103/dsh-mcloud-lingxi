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
