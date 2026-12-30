/**
 * 多账号池元数据、凭据解析、智能路由与故障转移判定。
 *
 * 原则：
 * - 凭据原文一律存放在 DSH `credentials` 服务里，偏好文件只存非敏感元数据（id/label/credentialRef/enabled/priority）。
 * - 主账号（`primary`）始终绑定原有的 `MCLOUD_API_KEY`（或配置的 `account.apiKeyEnv`），与 Models 页面及旧版单账号配置完全兼容。
 * - 故障转移只在尚未向用户输出任何正文/推理增量前触发，绝不在流式回答中途静默切换账号拼接输出。
 */

import { createHash, randomBytes } from 'node:crypto'
import { credentialRef } from '@deepseek-ai/dsh-credentials'

import { accountLabel, isExpired, maskPhone, normalizeCredential, tokenExpiryInfo } from './credential.js'

export const PRIMARY_ACCOUNT_ID = 'primary'

/** 为额外账号生成唯一的 DSH 凭据引用名（只含大写字母、数字与下划线）。 */
export function createPoolAccountSpec({ existingIds = [], label = '' } = {}) {
  const taken = new Set(existingIds)
  let id = ''
  for (let i = 0; i < 32; i += 1) {
    const candidate = `acc_${randomBytes(3).toString('hex')}`
    if (!taken.has(candidate)) {
      id = candidate
      break
    }
  }
  if (!id) id = `acc_${Date.now().toString(36)}`
  const ref = credentialRef(`MCLOUD_API_KEY_${id.toUpperCase()}`)
  return {
    id,
    label: String(label ?? '').trim().slice(0, 64),
    credentialRef: ref,
    enabled: true,
  }
}

/** 合并主账号与额外账号元数据，确保主账号始终存在且按 priority 有序。 */
export function normalizePoolMetas(rawAccounts, primaryRef) {
  const list = Array.isArray(rawAccounts) ? rawAccounts : []
  const seen = new Set()
  const out = []
  let hasPrimary = false
  for (let index = 0; index < list.length; index += 1) {
    const item = list[index]
    if (!item || typeof item !== 'object') continue
    const id = String(item.id ?? '').trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    const isPrimary = id === PRIMARY_ACCOUNT_ID
    if (isPrimary) hasPrimary = true
    out.push({
      id,
      label: String(item.label ?? '').trim().slice(0, 64),
      credentialRef: isPrimary ? primaryRef : String(item.credentialRef ?? '').trim(),
      enabled: item.enabled !== false,
      priority: Number.isFinite(Number(item.priority)) ? Math.trunc(Number(item.priority)) : index,
      isPrimary,
    })
  }
  if (!hasPrimary) {
    out.unshift({
      id: PRIMARY_ACCOUNT_ID,
      label: '',
      credentialRef: primaryRef,
      enabled: true,
      priority: -1,
      isPrimary: true,
    })
  }
  out.sort((a, b) => a.priority - b.priority)
  return out.map((entry, idx) => ({ ...entry, priority: idx }))
}

/** 计算一个账号令牌的短哈希，用来隔离多账号之间的上游 sessionId 缓存。 */
export function authorizationFingerprint(authorization) {
  return createHash('sha256').update(String(authorization ?? '')).digest('hex').slice(0, 16)
}

/**
 * 解析账号池里所有账号的当前状态（从 DSH 凭据服务实时读取，不缓存明文）。
 */
export async function resolvePoolAccounts({ credentials, primaryRef, rawAccounts, now = Date.now() }) {
  if (!credentials) {
    throw Object.assign(new Error('这个环境没有凭据服务，无法读取移动云盘令牌'), { code: 'NO_CREDENTIAL_STORE' })
  }
  const metas = normalizePoolMetas(rawAccounts, primaryRef)
  const results = []
  for (const meta of metas) {
    let raw = ''
    try {
      raw = (await credentials.resolve(meta.credentialRef))?.value || ''
    } catch {
      raw = ''
    }
    if (!raw) {
      results.push({
        ...meta,
        configured: false,
        usable: false,
        masked: '',
        displayName: meta.label || (meta.isPrimary ? '主账号' : meta.id),
        credential: null,
        expiresAt: null,
        expiry: tokenExpiryInfo(null, { now }),
        error: '未配置令牌',
        errorCode: 'MISSING_CREDENTIAL',
      })
      continue
    }
    const normalized = normalizeCredential(raw)
    if (!normalized.ok) {
      results.push({
        ...meta,
        configured: true,
        usable: false,
        masked: '',
        displayName: meta.label || (meta.isPrimary ? '主账号' : meta.id),
        credential: null,
        expiresAt: null,
        expiry: tokenExpiryInfo(null, { now }),
        error: `保存的令牌无效：${normalized.message}`,
        errorCode: 'INVALID_CREDENTIAL',
      })
      continue
    }
    const cred = normalized.credential
    const masked = maskPhone(cred.account) || accountLabel(cred)
    const expiry = tokenExpiryInfo(cred, { now })
    const expired = isExpired(cred, now)
    results.push({
      ...meta,
      configured: true,
      usable: meta.enabled && !expired,
      masked,
      displayName: meta.label || masked || (meta.isPrimary ? '主账号' : meta.id),
      credential: cred,
      authorization: cred.authorization,
      expiresAt: cred.expiresAt ?? null,
      expiry,
      ...(expired
        ? {
          error: `令牌已在 ${cred.expiresAt} 过期：重新登录移动云盘，或粘贴一条新的 Basic 令牌`,
          errorCode: 'AUTH',
        }
        : {}),
    })
  }
  return results
}

/**
 * 为一次灵犀对话挑选按优先级排列的候选账号：
 * 1. 只保留 enabled 且未过期的账号；
 * 2. 若指定了 preferredAccountId（例如引用了该账号的云盘文件），将其置顶；
 * 3. 在多个健康账号间，优先选择「未明确耗尽额度」且「当前未在切模型排队」的账号，
 *    其次保持用户设置的 priority 顺序。
 */
export function selectChatCandidates(poolAccounts, { preferredAccountId = '', isBusy, balanceOf } = {}) {
  const usable = (Array.isArray(poolAccounts) ? poolAccounts : []).filter((a) => a && a.usable && a.authorization)
  if (usable.length <= 1) return usable
  return usable
    .map((account, idx) => {
      const bal = typeof balanceOf === 'function' ? balanceOf(account.authorization) : undefined
      const exhausted = typeof bal === 'number' && Number.isFinite(bal) && bal <= 0
      const busy = typeof isBusy === 'function' ? Boolean(isBusy(account.authorization)) : false
      const preferred = Boolean(preferredAccountId && account.id === preferredAccountId)
      return { account, idx, exhausted, busy, preferred }
    })
    .sort((a, b) => {
      if (a.preferred !== b.preferred) return a.preferred ? -1 : 1
      if (a.exhausted !== b.exhausted) return a.exhausted ? 1 : -1
      if (a.busy !== b.busy) return a.busy ? 1 : -1
      return a.idx - b.idx
    })
    .map((entry) => entry.account)
}

/**
 * 为云盘面板/工具/命令解析目标账号：
 * - 显式传 accountId 时精确查找；
 * - 否则优先 defaultDriveAccountId；
 * - 再回退到第一个可用账号（优先主账号）；
 * - 都不可用时抛出与单账号一致的明确错误码。
 */
export function pickDriveAccount(poolAccounts, { accountId = '', defaultDriveAccountId = '' } = {}) {
  const list = Array.isArray(poolAccounts) ? poolAccounts : []
  const byId = (id) => (id ? list.find((item) => item.id === id) : undefined)
  const explicit = byId(String(accountId || '').trim())
  if (accountId && !explicit) {
    throw Object.assign(new Error(`找不到指定的云盘账号：${accountId}`), { code: 'ACCOUNT_NOT_FOUND', status: 404 })
  }
  const target = explicit
    || (defaultDriveAccountId ? byId(defaultDriveAccountId) : undefined)
    || list.find((item) => item.usable)
    || list.find((item) => item.isPrimary)
    || list[0]
  if (!target || !target.configured) {
    throw Object.assign(new Error(
      '还没有登录移动云盘：在设置页「移动云盘」里粘贴 Basic 令牌，或运行 /mcloud-login 用浏览器登录（令牌存放在 MCLOUD_API_KEY）',
    ), { code: 'MISSING_CREDENTIAL', status: 401 })
  }
  if (!target.credential) {
    throw Object.assign(new Error(target.error || '保存的令牌无效'), { code: target.errorCode || 'INVALID_CREDENTIAL', status: 401 })
  }
  if (target.expiry?.status === 'expired') {
    throw Object.assign(new Error(target.error || '令牌已过期'), { code: 'AUTH', status: 401 })
  }
  if (!target.enabled && explicit) {
    throw Object.assign(new Error(`账号「${target.displayName}」已被停用`), { code: 'ACCOUNT_DISABLED', status: 400 })
  }
  return target
}

const FAILOVER_MESSAGE_PATTERN = /额度不足|余额不足|token.?不足|次数.*用完|配额.*用完|达到上限|限流|请求过于频繁|rate.?limit|quota|too many requests|insufficient/i

/**
 * 判断一个尚未输出正文前发生的错误是否适合自动故障转移到账号池的下一个账号。
 */
export function isFailoverError(error) {
  if (!error) return false
  const code = String(error.code ?? '')
  if (code === 'ABORTED' || code === 'CONTEXT_WINDOW_EXCEEDED') return false
  if (code === 'AUTH' || code === 'MODEL_UNSUPPORTED' || code === 'RATE_LIMIT' || code === 'QUOTA_EXHAUSTED' || code === 'TRANSPORT') {
    return true
  }
  const status = Number(error.status)
  if (status === 401 || status === 403 || status === 406 || status === 429 || (status >= 500 && status < 600)) {
    return true
  }
  return FAILOVER_MESSAGE_PATTERN.test(String(error.message ?? ''))
}
