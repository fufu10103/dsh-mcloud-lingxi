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

/** 只保留认识的键，避免把脏数据写回。 */
function normalize(raw) {
  const out = {}
  if (raw && typeof raw === 'object') {
    if (typeof raw.showCreditDock === 'boolean') out.showCreditDock = raw.showCreditDock
    if (typeof raw.showModelDetail === 'boolean') out.showModelDetail = raw.showModelDetail
    if (typeof raw.enableDriveTools === 'boolean') out.enableDriveTools = raw.enableDriveTools
    if (typeof raw.driveReadOnly === 'boolean') out.driveReadOnly = raw.driveReadOnly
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
