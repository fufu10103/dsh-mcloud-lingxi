/**
 * Account state that the gateway keeps per token rather than per request.
 *
 * Two facts make this module necessary. The model is **account-level** state:
 * the chat body carries no model field, so a turn for model B must first switch
 * the account to B, and a success reply to that switch proves nothing — the
 * only evidence is the model named on the next answer. And the model catalogue
 * is read from the account, so a stale cache would offer models this account
 * cannot actually switch to.
 *
 * Caches here are keyed by the token, never global: the same process may hold
 * more than one cloud disk account.
 */

import { createHash } from 'node:crypto'

import { UpstreamError, fetchUserId, getAccountConfig, getAgentEntry, switchModel } from './wire.js'
import { looksMultimodal, visionFieldSupported } from './vision.js'

/** 取第一个正数：上游不同版本字段名不一，取不到就是 0。 */
function firstPositive(values) {
  for (const value of values) {
    const number = Number(value)
    if (Number.isFinite(number) && number > 0) return number
  }
  return 0
}

/** 是否支持图像输入（视觉）：字段特征 + 名称/代号特征 + 上游 ability 文案。 */
function isVisionModel(item) {
  if (!item || typeof item !== 'object') return false
  if (visionFieldSupported(item)) return true
  if (looksMultimodal(item.modelCode || item.modelType || item.code, item.description || item.name)) return true
  return typeof item.ability === 'string' && looksMultimodal('', item.ability)
}

const CACHE_TTL_MS = 5 * 60 * 1000
const CACHE_LIMIT = 200
/** The account catalogue holds 28 models; only the whitelist of ~13 answers. */
const FALLBACK_MODELS = [
  { code: 'blian_qwen38_max', name: 'Qwen3.8-Max', thinking: true },
  { code: 'huoshan_deepseek_v4_1_flash', name: 'DeepSeek-V4.1-Flash', thinking: false, vision: true },
  { code: 'huoshan_glm_5_3', name: 'GLM-5.3', thinking: false },
  { code: 'blian_qwen38_flash', name: 'Qwen3.8-Flash', thinking: true },
  { code: 'blian_deepseek_v4_pro', name: 'DeepSeek-V4-Pro', thinking: true },
  { code: 'blian_deepseek_v4_flash', name: 'DeepSeek-V4-Flash', thinking: true },
  { code: 'blian_qwen37_plus', name: 'Qwen3.7-Plus', thinking: true, vision: true },
  { code: 'blian_qwen36_plus', name: 'Qwen3.6-Plus', thinking: true },
  { code: 'blian_qwen35_plus', name: 'Qwen3.5-Plus', thinking: true, vision: true },
  { code: 'vlm_huoshan_2_0_lite_thinking_vision', name: '豆包-2.0-Lite', thinking: true, vision: true },
  { code: 'vlm_huoshan_2_0_mini_thinking_vision', name: '豆包-2.0-Mini', thinking: true, vision: true },
  { code: 'moma_glm_5_2', name: 'GLM-5.2', thinking: true },
  { code: 'jiutian', name: '九天大模型', thinking: false },
]

const userIdCache = new Map()
const catalogCache = new Map()
const activeModelCache = new Map()

function remember(cache, key, value) {
  if (!cache.has(key) && cache.size >= CACHE_LIMIT) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
  cache.set(key, { at: Date.now(), value })
}

function recall(cache, key) {
  const record = cache.get(key)
  if (!record) return undefined
  if (Date.now() - record.at >= CACHE_TTL_MS) {
    cache.delete(key)
    return undefined
  }
  return record.value
}

/** Forget everything learned about one token, after it stops working. */
/**
 * The cache key for one caller.
 *
 * The credential alone is the identity, because that is what the gateway keys
 * its own account state by. Two different tokens are two different accounts even
 * on one host, and one token is one account even across a restart.
 */
function cacheKeyOf(authorization) {
  return createHash('sha256').update(String(authorization ?? '')).digest('hex').slice(0, 32)
}

/**
 * Forget everything learned about one token.
 *
 * Called when a token stops working, and by tests that point the same token at a
 * fresh gateway: without this, a catalogue cached from the previous endpoint
 * would answer for the new one, and the symptom is a model that "does not exist"
 * even though the new endpoint serves it.
 */
export function forgetAccount(authorization) {
  const key = cacheKeyOf(authorization)
  userIdCache.delete(key)
  catalogCache.delete(key)
  activeModelCache.delete(key)
}

/** The static catalogue this plugin ships, used when the account call fails. */
export function fallbackModels() {
  return FALLBACK_MODELS.map((model) => ({ ...model, context: 0 }))
}

/** Resolve and cache the account's `userDomainId`. */
export async function ensureUserId({ authorization, signal, fetchImpl = fetch }) {
  const key = cacheKeyOf(authorization)
  const cached = recall(userIdCache, key)
  if (cached !== undefined) return cached
  const userId = await fetchUserId({ authorization, signal, fetchImpl })
  remember(userIdCache, key, userId)
  return userId
}

/**
 * Read the account's model list, joining the whitelist with its capabilities.
 *
 * @param options the credential and cancellation.
 * @returns every model this account may switch to, chat models first.
 */
export async function accountModels({ authorization, signal, fetchImpl = fetch }) {
  const key = cacheKeyOf(authorization)
  const cached = recall(catalogCache, key)
  if (cached) return cached

  const userId = await ensureUserId({ authorization, signal, fetchImpl })
  const [agentEntry, accountConfig] = await Promise.all([
    getAgentEntry({ authorization, userId, signal, fetchImpl }).catch(() => null),
    getAccountConfig({ authorization, userId, signal, fetchImpl }),
  ])

  const rawList = Array.isArray(agentEntry?.modelList)
    ? agentEntry.modelList
    : Array.isArray(accountConfig?.modelList) ? accountConfig.modelList : []

  const chatModels = rawList
    .map((item) => ({
      code: String(item.modelCode || item.modelType || item.code || '').trim(),
      name: String(item.description || item.name || '').trim(),
      ability: String(item.ability || '').trim(),
      kind: 'chat',
      // Positive test, matching `thinkingCapable` in the adapter: a field the
      // account did not send means the model's capability is unproven, and an
      // unproven capability must not become a control that does nothing.
      thinking: item.enableSetThinking === true,
      search: item.enableNetworkSearch === true,
      vision: isVisionModel(item),
      current: item.defaultMode === 1,
      // `maxInputLength` is a character ceiling on `dialogue`, not a token count.
      context: Number(item.maxInputLength) || 0,
      // 输出上限上游未必提供，字段名也不统一，取第一个正数，取不到就是 0。
      maxOutput: firstPositive([
        item.maxOutputLength, item.maxOutputToken, item.maxOutput,
        item.outputMaxLength, item.outputLength, item.maxTokens,
      ]),
    }))
    .filter((model) => model.code)

  if (!chatModels.length) throw new UpstreamError('这个账号没有可用的对话模型', { status: 502 })

  const imageModels = (Array.isArray(accountConfig?.imageModelInfoList) ? accountConfig.imageModelInfoList : [])
    .map((item) => ({ code: String(item.modelCode ?? '').trim(), name: String(item.modelName || item.modelCode || '').trim(), kind: 'image' }))
    .filter((model) => model.code)
  const videoModels = (Array.isArray(accountConfig?.videoModelInfoList) ? accountConfig.videoModelInfoList : [])
    .map((item) => ({ code: String(item.modelCode ?? '').trim(), name: String(item.modelName || item.modelCode || '').trim(), kind: 'video' }))
    .filter((model) => model.code)

  const models = [...chatModels, ...imageModels, ...videoModels]
  const current = chatModels.find((model) => model.current)
  if (current) remember(activeModelCache, key, current.code)
  remember(catalogCache, key, models)
  return models
}

/**
 * Find the account's model code for one requested model id.
 *
 * @param options the credential and the model id DSH asked for.
 * @returns the account's model code, or an empty string when it is not served.
 */
export async function resolveModelCode({ authorization, model, signal, fetchImpl = fetch }) {
  if (!model) return ''
  const models = await accountModels({ authorization, signal, fetchImpl })
  const match = models.find((item) => item.kind === 'chat' && (item.code === model || item.name === model))
  return match ? match.code : ''
}

/**
 * Make one model the account's active model.
 *
 * The cache records what the account is **believed to hold**, which is why it is
 * only written after the switch request succeeded. A failed switch must leave
 * the cache untouched, or every later turn would skip the switch and quietly
 * answer as the wrong model — the exact failure this guards.
 *
 * Even a successful switch is only a claim: the endpoint can answer 200 without
 * taking effect. The turn therefore reports the model the answer actually came
 * from, so a mismatch is visible rather than silent.
 *
 * @returns whether a switch request was made.
 */
export async function ensureActiveModel({ authorization, modelCode, thinking, webSearch, signal, fetchImpl = fetch }) {
  const key = cacheKeyOf(authorization)
  const cached = recall(activeModelCache, key)
  const cachedCode = typeof cached === 'string' ? cached : cached?.modelCode
  const cachedSearch = typeof cached === 'object' && cached ? cached.webSearch : undefined
  const searchMatches = webSearch === undefined || cachedSearch === undefined || cachedSearch === !!webSearch
  if (cachedCode === modelCode && searchMatches) return false
  const userId = await ensureUserId({ authorization, signal, fetchImpl })
  await switchModel({ authorization, userId, modelType: modelCode, thinking, webSearch, signal, fetchImpl })
  remember(activeModelCache, key, { modelCode, webSearch: webSearch === undefined ? cachedSearch : !!webSearch })
  return true
}

/**
 * Refresh a confirmed selection only if it is still current. An earlier SSE
 * may finish after another turn switched models or the account was forgotten.
 *
 * @param options the credential and the `modelType` the stream reported.
 */
export function observeActiveModel({ authorization, modelCode }) {
  if (!modelCode) return
  const key = cacheKeyOf(authorization)
  const cached = recall(activeModelCache, key)
  const cachedCode = typeof cached === 'string' ? cached : cached?.modelCode
  if (cachedCode === modelCode) remember(activeModelCache, key, cached)
}

/**
 * Serialise model switches per account.
 *
 * The model is account state, so two turns switching to different models would
 * otherwise interleave and leave one of them answering as the other.
 */
const accountQueues = new Map()

/** Whether this account currently holds the switch-to-headers lock. */
export function isAccountBusy(authorization) {
  return accountQueues.has(cacheKeyOf(authorization))
}

export function runAccountExclusive(authorization, task) {
  const key = cacheKeyOf(authorization)
  const previous = accountQueues.get(key) ?? Promise.resolve()
  const next = previous.then(task, task)
  const settled = next.then(() => {}, () => {})
  accountQueues.set(key, settled)
  settled.then(() => {
    if (accountQueues.get(key) === settled) accountQueues.delete(key)
  })
  return next
}
