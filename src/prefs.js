/**
 * 插件自有偏好：底部额度条显隐、模型选择器白名单、模型倍率。
 *
 * 单独存一个 JSON 文件，而不是写 profile 的配置 patch —— 独立 profile 插件里
 * `configEditor` / `ctx.fiber.entry` 不保证可达（CodeArts 也是把用量写自己的文件）。
 * 文件不可写时抛错，由路由层降级成 403。
 */
import { randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync, renameSync, unlinkSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

function prefsPath() {
  const home = process.env.DSH_HOME || join(homedir(), '.dsh')
  return join(home, '.mcloud-lingxi-prefs.json')
}

/** 规范化云盘允许路径条目（不允许 `..`，自动补前导 `/`）。 */
function normalizeAllowedPathEntry(raw) {
  const text = String(raw ?? '').trim().split(String.fromCharCode(92)).join('/')
  if (!text) return ''
  if (text === '/') return '/'
  const parts = text.split('/').filter((segment) => segment.length > 0)
  if (!parts.length) return '/'
  for (const segment of parts) {
    if (segment === '.' || segment === '..') return ''
  }
  return `/${parts.join('/')}`
}

/** 规范化账号池元数据（仅存非敏感元数据，绝不写入明文令牌）。 */
function normalizeAccounts(rawList) {
  if (!Array.isArray(rawList)) return undefined
  const out = []
  const seen = new Set()
  for (let index = 0; index < rawList.length; index += 1) {
    const item = rawList[index]
    if (!item || typeof item !== 'object') continue
    const id = String(item.id ?? '').trim()
    if (!id || !/^[A-Za-z0-9_-]{1,48}$/.test(id) || seen.has(id)) continue
    const credentialRef = String(item.credentialRef ?? '').trim()
    if (!credentialRef || !/^[A-Za-z0-9_:-]{1,96}$/.test(credentialRef)) continue
    seen.add(id)
    out.push({
      id,
      label: String(item.label ?? '').trim().slice(0, 64),
      credentialRef,
      enabled: item.enabled !== false,
      priority: Number.isFinite(Number(item.priority)) ? Math.trunc(Number(item.priority)) : index,
    })
  }
  return out
}

/** 只保留认识的键，避免把脏数据写回。 */
function normalize(raw) {
  const out = {}
  if (raw && typeof raw === 'object') {
    if (typeof raw.showCreditDock === 'boolean') out.showCreditDock = raw.showCreditDock
    if (typeof raw.showModelDetail === 'boolean') out.showModelDetail = raw.showModelDetail
    if (typeof raw.enableDriveTools === 'boolean') out.enableDriveTools = raw.enableDriveTools
    if (typeof raw.driveReadOnly === 'boolean') out.driveReadOnly = raw.driveReadOnly
    if (typeof raw.webSearchEnabled === 'boolean') out.webSearchEnabled = raw.webSearchEnabled
    if (typeof raw.autoFailover === 'boolean') out.autoFailover = raw.autoFailover
    if (typeof raw.defaultDriveAccountId === 'string') {
      out.defaultDriveAccountId = raw.defaultDriveAccountId.trim().slice(0, 48)
    }
    if (Array.isArray(raw.driveAllowedPaths)) {
      const cleaned = [...new Set(raw.driveAllowedPaths.map(normalizeAllowedPathEntry).filter(Boolean))]
      out.driveAllowedPaths = cleaned.includes('/') ? [] : cleaned
    }
    const accounts = normalizeAccounts(raw.accounts)
    if (accounts !== undefined) out.accounts = accounts
    if (Array.isArray(raw.enabledModels)) out.enabledModels = raw.enabledModels.filter((id) => typeof id === 'string')
    if (raw.modelRatios && typeof raw.modelRatios === 'object' && !Array.isArray(raw.modelRatios)) {
      const ratios = {}
      for (const [key, value] of Object.entries(raw.modelRatios)) {
        if (typeof value === 'number' && Number.isFinite(value)) ratios[key] = value
      }
      out.modelRatios = ratios
    }
    if (raw.modelVision && typeof raw.modelVision === 'object' && !Array.isArray(raw.modelVision)) {
      const vision = {}
      for (const [key, value] of Object.entries(raw.modelVision)) {
        if (typeof value === 'boolean') vision[key] = value
      }
      out.modelVision = vision
    }
  }
  return out
}

/** 读取偏好；文件不存在/损坏时返回空对象（调用方按 Config 默认处理）。 */
export function readPrefs() {
  try {
    return normalize(JSON.parse(readFileSync(prefsPath(), 'utf8')))
  } catch {
    return {}
  }
}

/** 合并写入偏好，返回写入后的完整偏好。写失败抛错。 */
export function writePrefs(patch) {
  const next = { ...readPrefs(), ...normalize(patch) }
  const file = prefsPath()
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
  try {
    writeFileSync(tmp, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 })
    renameSync(tmp, file)
  } catch (error) {
    try { unlinkSync(tmp) } catch { /* ignore */ }
    throw error
  }
  return next
}
