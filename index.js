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
import { browserLoginAvailable, startBrowserLogin } from './src/login.js'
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
      `还没有登录移动云盘：在 Settings → Models →「${PROVIDER_NAME}」里粘贴 Basic 令牌，`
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

  ctx.inject(['commands'], (commandable) => {
    commandable.commands.register({
      name: 'mcloud-login',
      description: '移动云盘灵犀：打开浏览器登录窗口，扫码或短信登录',
      handler: async (invocation) => {
        if (!config.allowBrowserLogin) {
          return { kind: 'error', text: '这个配置关掉了浏览器登录；改用 Settings → Models 里粘贴 Basic 令牌' }
        }
        const available = browserLoginAvailable()
        if (!available.ok) {
          return { kind: 'error', text: `${available.reason}。可以在 Settings → Models 里粘贴一条 Basic 令牌。` }
        }
        try {
          const result = await startBrowserLogin({
            timeoutMs: 300_000,
            intervalMs: 1500,
            // Reported as the form appears, so the user is told to type rather
            // than left guessing whether the window is ready.
            onFormReady: () => {
              commandable.logger?.info?.('mcloud-lingxi: 登录窗口已打开手机号登录表单')
            },
            verify: async (base64) => {
              await ensureUserId({ authorization: `Basic ${base64}`, signal: invocation.signal })
              return { ok: true }
            },
            signal: invocation.signal,
          })
          if (!result.ok) return { kind: 'error', text: result.reason }
          await writeCredential(ctx, config, { base64: result.base64 })
          return {
            kind: 'success',
            text: `登录成功：${maskPhone(result.account) || '云盘账号'}。现在可以在模型选择器里选灵犀的模型了。`,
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
