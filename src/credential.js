const BASIC_PREFIX = 'Basic '
const BASIC_PATTERN = /^Basic\s+([A-Za-z0-9+/=]{16,})$/i
const BASE64_SHAPED_PATTERN = /^[A-Za-z0-9+/=]{24,}$/
const PHONE_PATTERN = /^1[3-9]\d{9}$/
const ALLOWED_PREFIXES = new Set(['mobile', 'pc'])

function decodeBase64(text) {
  try {
    return Buffer.from(text, 'base64').toString('utf8')
  } catch {
    return ''
  }
}

function expiryFromToken(token) {
  for (const segment of String(token).split(/[|,;]/)) {
    const trimmed = segment.trim()
    if (!/^\d{13}$/.test(trimmed)) continue
    const epoch = Number(trimmed)
    if (epoch > Date.UTC(2015, 0, 1) && epoch < Date.UTC(2100, 0, 1)) {
      return new Date(epoch).toISOString()
    }
  }
  return null
}

function authorizationOf(base64Value) {
  return `${BASIC_PREFIX}${base64Value}`
}

function accepted(base64Value, account, token) {
  return {
    ok: true,
    credential: {
      base64: base64Value,
      authorization: authorizationOf(base64Value),
      account: account || '',
      token: token || '',
      expiresAt: expiryFromToken(token || ''),
    },
  }
}

/**
 * Normalise whatever the user pasted into one Basic credential.
 *
 * The Models page accepts only printable non-space ASCII, so the recommended
 * input is the bare base64 payload; the full `Basic …` header and the
 * `mobile:phone:token` triple are accepted too, because that is what the cloud
 * disk's own login response shows.
 *
 * @param rawInput pasted text.
 * @returns the normalised credential, or a message describing what is wrong.
 */
export function normalizeCredential(rawInput) {
  const pasted = String(rawInput ?? '').trim()
  if (!pasted) return { ok: false, message: '还没有令牌：粘贴云盘登录响应里的 Basic 令牌（或 Base64 部分）' }

  const basicMatch = BASIC_PATTERN.exec(pasted)
  if (basicMatch) {
    const decoded = decodeBase64(basicMatch[1])
    const parts = decoded.split(':')
    if (parts.length >= 3) return accepted(basicMatch[1], parts[1], parts.slice(2).join(':'))
    return accepted(basicMatch[1], '', '')
  }

  if (BASE64_SHAPED_PATTERN.test(pasted) && !pasted.includes(':')) {
    const decoded = decodeBase64(pasted)
    const parts = decoded.split(':')
    if (parts.length >= 3) return accepted(pasted, parts[1], parts.slice(2).join(':'))
    return accepted(pasted, '', '')
  }

  const triple = pasted.split(':')
  if (triple.length >= 3) {
    const [rawPrefix, rawAccount, ...rest] = triple
    const account = rawAccount.trim()
    if (PHONE_PATTERN.test(account)) {
      const prefix = ALLOWED_PREFIXES.has(rawPrefix.trim().toLowerCase()) ? rawPrefix.trim().toLowerCase() : 'mobile'
      const token = rest.join(':').trim()
      if (token) {
        const encoded = Buffer.from(`${prefix}:${account}:${token}`, 'utf8').toString('base64')
        return accepted(encoded, account, token)
      }
    }
  }

  if (PHONE_PATTERN.test(pasted)) {
    return { ok: false, message: '只看到手机号，还缺令牌：需要整条 `Basic …`，或 `mobile:手机号:令牌`' }
  }
  return {
    ok: false,
    message: '认不出这是哪种令牌：粘贴整条 `Basic …`、它的 Base64 部分，或 `mobile:手机号:令牌`',
  }
}

/** Default threshold (days) before expiry to surface a gentle warning. */
export const EXPIRY_WARN_DAYS = 3

const DAY_MS = 24 * 60 * 60 * 1000

/** Whether a normalised credential's own expiry stamp has already passed. */
export function isExpired(credential, now = Date.now()) {
  const expiresAt = credential?.expiresAt
  if (!expiresAt) return false
  const expiryTime = Date.parse(expiresAt)
  return Number.isFinite(expiryTime) ? expiryTime <= now : false
}

/**
 * Inspect a normalised credential's expiry state for UI badges and `/mcloud`.
 *
 * @param credential normalised credential object (or `{ expiresAt }`).
 * @param options optional `warnDays` and `now` timestamp for deterministic tests.
 * @returns `{ expiresAt, remainingMs, remainingDays, status }`.
 */
export function tokenExpiryInfo(credential, { warnDays = EXPIRY_WARN_DAYS, now = Date.now() } = {}) {
  const expiresAt = credential?.expiresAt ?? null
  if (!expiresAt) {
    return { expiresAt: null, remainingMs: null, remainingDays: null, status: 'unknown' }
  }
  const expiryTime = Date.parse(expiresAt)
  if (!Number.isFinite(expiryTime)) {
    return { expiresAt: null, remainingMs: null, remainingDays: null, status: 'unknown' }
  }
  const remainingMs = expiryTime - now
  if (remainingMs <= 0) {
    return { expiresAt, remainingMs: 0, remainingDays: 0, status: 'expired' }
  }
  const remainingDays = Math.max(1, Math.ceil(remainingMs / DAY_MS))
  const status = remainingMs <= Math.max(1, Number(warnDays) || EXPIRY_WARN_DAYS) * DAY_MS ? 'expiring' : 'ok'
  return { expiresAt, remainingMs, remainingDays, status }
}

/** Mask a bound phone number for display. */
export function maskPhone(value) {
  const match = /1[3-9]\d{9}/.exec(String(value ?? '').replace(/[\s-]/g, ''))
  if (!match) return ''
  return `${match[0].slice(0, 3)}****${match[0].slice(7)}`
}

/** A short label naming the bound account, for status text. */
export function accountLabel(credential) {
  const masked = maskPhone(credential?.account)
  if (masked) return masked
  const tail = String(credential?.token ?? '').slice(-4)
  return tail ? `令牌 …${tail}` : ''
}
