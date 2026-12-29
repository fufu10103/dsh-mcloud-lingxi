/**
 * Upstream HTTP for the China Mobile Cloud "AI space" (灵犀) gateway.
 *
 * Every request carries the same three identifying headers the cloud disk app
 * sends. The version header is not cosmetic: chat and upload routes answer
 * `v1`, while the `config`/`agent` family refuses a `v1` request.
 */

const CLIENT_INFO = '||9|7.18.1|shell|shellVs|visitorId||android 13||||||'

/**
 * The complete list of environment variables this plugin reads.
 *
 * Every override is named here, with its default, so a security review can
 * confirm the whole surface in one place instead of searching for
 * `process.env` across the package. Nothing else is read from the environment,
 * and no value is ever sent anywhere except the gateway it configures.
 */
const ENVIRONMENT_DEFAULTS = Object.freeze({
  MCLOUD_AI_BASE: 'https://ai.yun.139.com',
  MCLOUD_USER_BASE: 'https://user-njs.yun.139.com',
  MCLOUD_BENEFIT_BASE: 'https://ypqy.mcloud.139.com',
  MCLOUD_PERSONAL_BASE: 'https://personal-kd-njs.yun.139.com',
  MCLOUD_ORCH_BASE: 'https://yun.139.com',
  MCLOUD_SOURCE_CHANNEL: '101',
  MCLOUD_H5_VERSION: '2.4.2',
})

/** The variables this module reads; exported so a review can enumerate them. */
export const ENVIRONMENT_KEYS = Object.freeze(Object.keys(ENVIRONMENT_DEFAULTS))

/**
 * Read one declared variable, falling back to its default.
 *
 * @param key one of {@link ENVIRONMENT_KEYS}.
 * @returns the configured or default value.
 */
export function environmentValue(key) {
  const fallback = ENVIRONMENT_DEFAULTS[key]
  const read = process.env[key]
  return read === undefined || read === '' ? fallback : read
}

function validateEndpointUrl(raw, key) {
  const text = trimSlash(raw)
  let parsed
  try {
    parsed = new URL(text)
  } catch {
    throw new Error(`环境变量 ${key} 不是合法的 URL：${text}`)
  }
  if (parsed.protocol === 'https:') return text
  const isLoopback = parsed.protocol === 'http:'
    && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost' || parsed.hostname === '[::1]')
  if (isLoopback) return text
  throw new Error(`环境变量 ${key} 必须使用 https://（仅本地回环允许 http://）：${text}`)
}

/** Gateway overrides, read once per call so a deployment can point at a gray environment. */
export const ENDPOINTS = {
  get ai() {
    return validateEndpointUrl(environmentValue('MCLOUD_AI_BASE'), 'MCLOUD_AI_BASE')
  },
  get user() {
    return validateEndpointUrl(environmentValue('MCLOUD_USER_BASE'), 'MCLOUD_USER_BASE')
  },
  get benefit() {
    return validateEndpointUrl(environmentValue('MCLOUD_BENEFIT_BASE'), 'MCLOUD_BENEFIT_BASE')
  },
  get personal() {
    return validateEndpointUrl(environmentValue('MCLOUD_PERSONAL_BASE'), 'MCLOUD_PERSONAL_BASE')
  },
  get orch() {
    return validateEndpointUrl(environmentValue('MCLOUD_ORCH_BASE'), 'MCLOUD_ORCH_BASE')
  },
  get sourceChannel() {
    return String(environmentValue('MCLOUD_SOURCE_CHANNEL'))
  },
  get h5Version() {
    return String(environmentValue('MCLOUD_H5_VERSION'))
  },
}

function trimSlash(value) {
  return String(value).replace(/\/+$/, '')
}

/** One upstream failure with the status and code a caller routes on. */
export class UpstreamError extends Error {
  constructor(message, { status = 502, code = '', body = '' } = {}) {
    super(message)
    this.name = 'UpstreamError'
    this.status = status
    this.code = code
    this.body = body
  }
}

function requestHeaders({ authorization, version, accept }) {
  return {
    'content-type': 'application/json',
    authorization,
    'x-yun-api-version': version,
    'x-yun-app-channel': ENDPOINTS.sourceChannel,
    'x-yun-client-info': CLIENT_INFO,
    'x-yun-tid': globalThis.crypto.randomUUID(),
    accept,
  }
}

/** POST a JSON body and unwrap the `{ success, data }` envelope. */
export async function postJson(url, { authorization, body, version = 'v2', signal, fetchImpl = fetch }) {
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: requestHeaders({ authorization, version, accept: 'application/json' }),
    body: JSON.stringify(body ?? {}),
    signal,
  })
  const text = await response.text()
  let parsed = null
  try {
    parsed = JSON.parse(text)
  } catch {
    parsed = null
  }
  if (!response.ok || parsed === null || parsed.success === false) {
    throw new UpstreamError(
      parsed?.message || parsed?.msg || text.slice(0, 200) || `HTTP ${response.status}`,
      { status: response.status, code: String(parsed?.code ?? ''), body: text.slice(0, 2000) },
    )
  }
  return parsed
}

/** Resolve the account's `userDomainId`, which every other route is keyed by. */
export async function fetchUserId({ authorization, signal, fetchImpl = fetch }) {
  const payload = await postJson(`${ENDPOINTS.user}/user/getUser`, {
    authorization,
    body: {},
    version: 'v1',
    fetchImpl,
    signal,
  }).catch((error) => {
    if (error?.status === 404 || error?.status === 405) {
      return postJson(`${ENDPOINTS.user}/user/getUser`, { authorization, body: {}, version: 'v2', fetchImpl, signal })
    }
    throw error
  })
  const userId = String(payload?.data?.userDomainId || payload?.data?.userId || '')
  if (!userId) {
    throw new UpstreamError('换 userId 失败：响应里没有 userDomainId', {
      body: JSON.stringify(payload).slice(0, 500),
    })
  }
  return userId
}

/**
 * Open one streamed chat turn.
 *
 * The endpoint has no model field: the model is account state, changed through
 * {@link switchModel}. `dialogue` is the current turn and is the only part the
 * server length-checks; `prompt` carries the system text, the tool manual and
 * the earlier history, and is not checked.
 */
export async function postChat({
  authorization,
  userId,
  dialogue,
  prompt = '',
  thinking = false,
  webSearch = true,
  sessionId = '',
  attachment,
  signal,
  fetchImpl = fetch,
}) {
  const body = {
    userId,
    sessionId,
    applicationType: 'chat',
    applicationId: '',
    sourceChannel: ENDPOINTS.sourceChannel,
    dialogueInput: {
      dialogue,
      prompt,
      inputTime: localIso(),
      enableForceLlm: false,
      enableForceNetworkSearch: !!webSearch,
      enableModelThinking: !!thinking,
      enableAllNetworkSearch: false,
      enableKnowledgeAndNetworkSearch: false,
      enableRegenerate: false,
      versionInfo: { h5Version: ENDPOINTS.h5Version },
      extInfo: '{}',
      sortInfo: {},
      toolSetting: { imageToolSetting: { enableLlmDescribe: true } },
      ...(attachment ? { attachment } : {}),
    },
  }
  const response = await fetchImpl(`${ENDPOINTS.ai}/api/outer/assistant/chat/v2/add`, {
    method: 'POST',
    headers: requestHeaders({ authorization, version: 'v1', accept: 'text/event-stream' }),
    body: JSON.stringify(body),
    signal,
  })
  return { response, body }
}

/** Read the account-level agent entry, which holds the model whitelist. */
export async function getAgentEntry({ authorization, userId, signal, fetchImpl = fetch }) {
  const payload = await postJson(`${ENDPOINTS.ai}/api/adapter/assistant/agent/list`, {
    authorization,
    body: { userId, sourceChannel: ENDPOINTS.sourceChannel },
    version: 'v1',
    fetchImpl,
    signal,
  })
  const agents = Array.isArray(payload?.data?.agentList) ? payload.data.agentList : []
  return agents.find((agent) => agent?.agentId === 'lingxi') || agents[0] || {}
}

/** Read the account-level assistant configuration, which holds image and video models. */
export async function getAccountConfig({ authorization, userId, signal, fetchImpl = fetch }) {
  const payload = await postJson(`${ENDPOINTS.ai}/api/adapter/assistant/agent/config/get`, {
    authorization,
    body: { userId, sourceChannel: ENDPOINTS.sourceChannel, agentId: 'lingxi' },
    version: 'v1',
    fetchImpl,
    signal,
  })
  return payload.data || {}
}

/**
 * Switch the account's active model.
 *
 * The model is account state, so this is the only way to reach a model other
 * than the account default: the chat body has no model field at all.
 *
 * Which endpoint does this matters, and the obvious one is a trap. The newer
 * `/api/adapter/assistant/agent/config/set` answers `success: true` and does
 * nothing — a turn after it still comes back as the previous model. The older
 * `/api/outer/assistant/chat/config`, with `modelType` in the body, is the one
 * that actually takes effect. So this uses the older endpoint, and the caller
 * still must not trust the reply: only `flowResult.modelType` on the next answer
 * proves the switch landed.
 */
export async function switchModel({ authorization, userId, modelType, thinking, webSearch, signal, fetchImpl = fetch }) {
  const result = await postJson(`${ENDPOINTS.ai}/api/outer/assistant/chat/config`, {
    authorization,
    body: {
      userId,
      sourceChannel: ENDPOINTS.sourceChannel,
      modelType,
      ...thinking === undefined ? {} : { modelThinkingStatus: !!thinking },
      ...webSearch === undefined ? {} : { networkSearchStatus: !!webSearch },
    },
    version: 'v1',
    fetchImpl,
    signal,
  })
  return result
}

/** Read the remaining token allowance for this account. */
export async function readTokenBenefit({ authorization, userId, signal, fetchImpl = fetch }) {
  const payload = await postJson(`${ENDPOINTS.benefit}/isbo2/openApi/queryAvailableBenefitV2`, {
    authorization,
    body: { account: { userDomainId: userId }, benefitNo: 'RHR135' },
    version: 'v1',
    fetchImpl,
    signal,
  })
  const items = Array.isArray(payload?.data?.userAvailableBenefitList)
    ? payload.data.userAvailableBenefitList
    : Array.isArray(payload?.userAvailableBenefitList)
      ? payload.userAvailableBenefitList
      : []
  const entry = items.find((item) => String(item?.benefitNo || item?.benefitCode || '') === 'RHR135') || items[0]
  if (!entry) throw new UpstreamError('权益接口没返回 RHR135 这一项')
  const granted = Number(entry.benefitValue) || 0
  const used = Number(entry.benefitUsed) || 0
  return { granted, used, balance: Math.max(0, granted - used) }
}

function pad(value, width = 2) {
  return String(Math.abs(value)).padStart(width, '0')
}

/** Format an instant the way the app sends `inputTime`: local time with an offset. */
export function localIso(date = new Date()) {
  const offsetMinutes = -date.getTimezoneOffset()
  const sign = offsetMinutes >= 0 ? '+' : '-'
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T`
    + `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.`
    + `${pad(date.getMilliseconds(), 3)}${sign}${pad(Math.trunc(offsetMinutes / 60))}:${pad(offsetMinutes % 60)}`
  )
}
