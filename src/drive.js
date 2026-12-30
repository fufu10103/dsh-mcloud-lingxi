/**
 * 中国移动云盘（个人云 `/hcy/*` 与空间配额）客户端。
 *
 * 复用本插件现有的 Basic 令牌（`MCLOUD_API_KEY`）和 `ENDPOINTS.personal` / `ENDPOINTS.user`，
 * 不需要二次登录，也不引入任何第三方依赖。
 */

import { createHash, randomBytes } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, open, rename, stat, unlink } from 'node:fs/promises'
import { basename, dirname, resolve } from 'node:path'

import { ensureUserId } from './account.js'
import { normalizeCredential } from './credential.js'
import { ENDPOINTS, UpstreamError } from './wire.js'

const DRIVE_CLIENT_INFO = '||9|7.14.0|chrome|120.0.0.0|||windows 10||zh-CN|||'
const DEFAULT_PAGE_SIZE = 100
const MAX_PAGE_SIZE = 200
const MAX_FOLDER_PAGES = 20
const MAX_SEARCH_PAGES = 200
const UPLOAD_PART_SIZE = 100 * 1024 * 1024
const DEFAULT_MAX_TEXT_BYTES = 64 * 1024
const DEFAULT_MAX_DOWNLOAD_BYTES = 200 * 1024 * 1024
const MAX_DOWNLOAD_BYTES = 200 * 1024 * 1024
const MAX_LOCAL_UPLOAD_BYTES = 1024 * 1024 * 1024

const ORDER_BY_ALLOWED = new Set(['updated_at', 'created_at', 'name', 'size'])
const ORDER_DIR_ALLOWED = new Set(['ASC', 'DESC'])
const RENAME_MODE_ALLOWED = new Set(['auto_rename', 'force_rename', 'refuse'])

function md5Hex(text) {
  return createHash('md5').update(String(text), 'utf8').digest('hex')
}

function formatSignTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0')
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} `
    + `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
  )
}

function randomNonce(length = 16) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
  const bytes = randomBytes(length)
  let out = ''
  for (let i = 0; i < length; i += 1) out += alphabet[bytes[i] % alphabet.length]
  return out
}

function hasPathSeparator(name) {
  return name.includes('/') || name.includes(String.fromCharCode(92))
}

function assertSafeHttpUrl(rawUrl, label = '下载地址') {
  let parsed
  try {
    parsed = new URL(String(rawUrl ?? ''))
  } catch {
    throw new UpstreamError(`云盘接口返回了无效的${label}`)
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new UpstreamError(`云盘接口返回了不安全的${label}协议：${parsed.protocol}`)
  }
  return parsed.href
}

/**
 * 计算移动云盘个人云接口的 `mcloud-sign` 签名。
 *
 * 规则：对 JSON 请求体做 `encodeURIComponent` 后按字符排序并 Base64，
 * 与 `ts:randStr` 分别 MD5 后拼接再做一次大写 MD5。
 */
export function calculateMcloudSign(bodyText, timestamp, randStr) {
  const encoded = encodeURIComponent(String(bodyText ?? ''))
  const sorted = encoded.split('').sort().join('')
  const b64 = Buffer.from(sorted, 'utf8').toString('base64')
  return md5Hex(md5Hex(b64) + md5Hex(`${timestamp}:${randStr}`)).toUpperCase()
}

function buildDriveHeaders({ authorization, bodyText, now }) {
  const ts = formatSignTimestamp(now)
  const randStr = randomNonce(16)
  const sign = calculateMcloudSign(bodyText, ts, randStr)
  return {
    accept: 'application/json, text/plain, */*',
    'content-type': 'application/json',
    authorization,
    caller: 'web',
    'cms-device': 'default',
    'mcloud-channel': '1000101',
    'mcloud-client': '10701',
    'mcloud-route': '001',
    'mcloud-sign': `${ts},${randStr},${sign}`,
    'mcloud-version': '7.14.0',
    origin: 'https://yun.139.com',
    referer: 'https://yun.139.com/w/',
    'inner-hcy-router-https': '1',
    'x-deviceinfo': DRIVE_CLIENT_INFO,
    'x-huawei-channelsrc': '10000034',
    'x-inner-ntwk': '2',
    'x-m4c-caller': 'PC',
    'x-m4c-src': '10002',
    'x-svctype': '1',
    'x-yun-api-version': 'v1',
    'x-yun-app-channel': '10000034',
    'x-yun-channel-source': '10000034',
    'x-yun-client-info': DRIVE_CLIENT_INFO,
    'x-yun-module-type': '100',
    'x-yun-svc-type': '1',
    'x-yun-tid': globalThis.crypto.randomUUID(),
  }
}

/** 发送移动云盘 JSON POST 请求并解包 `{ success, code, message, data }`。 */
export async function postDriveJson(url, { authorization, body = {}, signal, fetchImpl = fetch, now }) {
  const bodyText = JSON.stringify(body ?? {})
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: buildDriveHeaders({ authorization, bodyText, now }),
    body: bodyText,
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

/** 规范化云盘绝对路径，禁止 `..` 越界。 */
export function normalizeCloudPath(input = '/') {
  const raw = String(input ?? '').trim().split(String.fromCharCode(92)).join('/')
  if (!raw || raw === '/') return '/'
  const parts = raw.split('/').filter((segment) => segment.length > 0)
  for (const segment of parts) {
    if (segment === '.' || segment === '..') {
      throw new Error(`云盘路径不能包含 "${segment}"：${input}`)
    }
  }
  return `/${parts.join('/')}`
}

/** 拼接云盘子路径。 */
export function joinCloudPath(parentPath, name) {
  const base = normalizeCloudPath(parentPath)
  const cleanName = String(name ?? '').replace(/^\/+|\/+$/g, '')
  if (!cleanName) return base
  return base === '/' ? `/${cleanName}` : `${base}/${cleanName}`
}

/** 字节数格式化，便于命令和工具摘要输出。 */
export function formatBytes(bytes) {
  const value = Number(bytes)
  if (!Number.isFinite(value) || value < 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let current = value
  let index = 0
  while (current >= 1024 && index < units.length - 1) {
    current /= 1024
    index += 1
  }
  return index === 0 ? `${Math.trunc(current)} B` : `${current.toFixed(current >= 100 ? 0 : current >= 10 ? 1 : 2)} ${units[index]}`
}

function normalizeDriveItem(item, parentPath = '') {
  const isFolder = item?.type === 'folder'
  const name = String(item?.name ?? '')
  return {
    fileId: String(item?.fileId ?? ''),
    name,
    type: isFolder ? 'folder' : 'file',
    size: isFolder ? 0 : Math.max(0, Number(item?.size) || 0),
    createdAt: String(item?.createdAt ?? ''),
    updatedAt: String(item?.updatedAt ?? ''),
    ...(parentPath ? { path: joinCloudPath(parentPath, name) } : {}),
  }
}

/** 查询云盘存储空间配额。 */
export async function getDiskQuota({ authorization, userId, signal, fetchImpl = fetch }) {
  const resolvedUserId = userId || await ensureUserId({ authorization, signal, fetchImpl })
  const payload = await postDriveJson(`${ENDPOINTS.user}/user/disk/quota/detail`, {
    authorization,
    body: { userDomainId: resolvedUserId },
    signal,
    fetchImpl,
  })
  const data = payload?.data || {}
  const totalMB = Math.max(0, Number(data.diskSize) || 0)
  const freeMB = Math.max(0, Number(data.freeDiskSize) || 0)
  const usedMB = Math.max(0, totalMB - freeMB)
  const totalBytes = totalMB * 1024 * 1024
  const freeBytes = freeMB * 1024 * 1024
  const usedBytes = Math.max(0, totalBytes - freeBytes)
  const usedPercent = totalMB > 0 ? Number(((usedMB / totalMB) * 100).toFixed(2)) : 0
  return {
    totalBytes,
    usedBytes,
    freeBytes,
    totalText: formatBytes(totalBytes),
    usedText: formatBytes(usedBytes),
    freeText: formatBytes(freeBytes),
    usedPercent,
  }
}

/** 列出指定目录（按 `parentFileId`，根目录为 `/`）的一页内容。 */
export async function listFolder({
  authorization,
  parentFileId = '/',
  pageCursor = '',
  pageSize = DEFAULT_PAGE_SIZE,
  orderBy = 'updated_at',
  orderDirection = 'DESC',
  parentPath = '',
  signal,
  fetchImpl = fetch,
}) {
  const safePageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.trunc(Number(pageSize) || DEFAULT_PAGE_SIZE)))
  const safeOrderBy = ORDER_BY_ALLOWED.has(orderBy) ? orderBy : 'updated_at'
  const safeOrderDir = ORDER_DIR_ALLOWED.has(String(orderDirection).toUpperCase())
    ? String(orderDirection).toUpperCase()
    : 'DESC'
  const payload = await postDriveJson(`${ENDPOINTS.personal}/hcy/file/list`, {
    authorization,
    body: {
      parentFileId: String(parentFileId || '/'),
      pageInfo: {
        pageCursor: String(pageCursor || ''),
        pageSize: safePageSize,
      },
      orderBy: safeOrderBy,
      orderDirection: safeOrderDir,
      imageThumbnailStyleList: ['Small', 'Large'],
    },
    signal,
    fetchImpl,
  })
  const data = payload?.data || {}
  const rawItems = Array.isArray(data.items) ? data.items : []
  return {
    items: rawItems.map((item) => normalizeDriveItem(item, parentPath)).filter((item) => item.fileId),
    nextPageCursor: String(data.nextPageCursor ?? ''),
  }
}

/** 把人类可读的云盘路径（如 `/文档/报告.pdf`）逐级解析为节点信息与 `fileId`。 */
export async function resolveCloudPath({ authorization, path = '/', signal, fetchImpl = fetch }) {
  const normalized = normalizeCloudPath(path)
  if (normalized === '/') {
    return { fileId: '/', name: '/', type: 'folder', size: 0, path: '/', createdAt: '', updatedAt: '' }
  }
  const segments = normalized.slice(1).split('/')
  let current = { fileId: '/', name: '/', type: 'folder', size: 0, path: '/', createdAt: '', updatedAt: '' }
  let currentPath = '/'
  for (let i = 0; i < segments.length; i += 1) {
    if (current.type !== 'folder') {
      throw new Error(`路径中的 "${currentPath}" 是文件，不是文件夹`)
    }
    const targetName = segments[i]
    let cursor = ''
    let found = null
    const cursors = new Set()
    for (let page = 0; page < MAX_FOLDER_PAGES; page += 1) {
      cursors.add(cursor)
      const listed = await listFolder({
        authorization,
        parentFileId: current.fileId,
        pageCursor: cursor,
        pageSize: DEFAULT_PAGE_SIZE,
        parentPath: currentPath,
        signal,
        fetchImpl,
      })
      found = listed.items.find((item) => item.name === targetName) || null
      if (found) break
      if (!listed.nextPageCursor) {
        throw new Error(`云盘路径不存在：${joinCloudPath(currentPath, targetName)}`)
      }
      cursor = listed.nextPageCursor
      if (cursors.has(cursor)) {
        throw new Error(`云盘目录 ${currentPath} 的分页游标重复，无法确认路径：${normalized}`)
      }
    }
    if (!found) {
      throw Object.assign(new Error(`云盘目录 ${currentPath} 达到分页上限（${MAX_FOLDER_PAGES} 页），无法确认路径：${normalized}，请改用 fileId`), { code: 'DRIVE_PATH_PAGE_LIMIT' })
    }
    current = found
    currentPath = found.path || joinCloudPath(currentPath, found.name)
  }
  return current
}

/** 按路径或目录 fileId 列出内容。 */
export async function listDrive({
  authorization,
  path,
  fileId,
  pageCursor = '',
  pageSize = DEFAULT_PAGE_SIZE,
  orderBy = 'updated_at',
  orderDirection = 'DESC',
  signal,
  fetchImpl = fetch,
}) {
  let folder = { fileId: String(fileId || '/'), name: '/', type: 'folder', path: '' }
  if (!fileId) {
    const resolved = await resolveCloudPath({ authorization, path: path || '/', signal, fetchImpl })
    if (resolved.type !== 'folder') {
      throw new Error(`"${resolved.path || path}" 是文件，无法按目录列出`)
    }
    folder = resolved
  } else if (fileId === '/') {
    folder.path = '/'
  }
  const listed = await listFolder({
    authorization,
    parentFileId: folder.fileId,
    pageCursor,
    pageSize,
    orderBy,
    orderDirection,
    parentPath: folder.path || '',
    signal,
    fetchImpl,
  })
  return {
    folder: { fileId: folder.fileId, name: folder.name, path: folder.path || '' },
    items: listed.items,
    nextPageCursor: listed.nextPageCursor,
  }
}

/** 有界广度优先搜索云盘文件/目录（按文件名大小写不敏感包含匹配）。 */
export async function searchDrive({
  authorization,
  query,
  path = '/',
  fileId,
  maxDepth = 4,
  maxDirs = 40,
  maxResults = 50,
  signal,
  fetchImpl = fetch,
}) {
  const needle = String(query ?? '').trim().toLowerCase()
  if (!needle) throw new Error('搜索关键词不能为空')
  const depth = Number(maxDepth)
  const safeDepth = Number.isFinite(depth) ? Math.min(8, Math.max(0, Math.trunc(depth))) : 4
  const safeDirs = Math.min(200, Math.max(1, Math.trunc(Number(maxDirs) || 40)))
  const safeResults = Math.min(200, Math.max(1, Math.trunc(Number(maxResults) || 50)))

  let root = { fileId: String(fileId || '/'), path: '/' }
  if (!fileId) {
    const resolved = await resolveCloudPath({ authorization, path: path || '/', signal, fetchImpl })
    if (resolved.type !== 'folder') {
      throw new Error(`搜索起点 "${resolved.path || path}" 不是文件夹`)
    }
    root = { fileId: resolved.fileId, path: resolved.path }
  } else if (root.fileId !== '/' && String(path).trim().startsWith('/')) {
    // fileId 决定查询目标；面板可附带已知的绝对路径，用于展示搜索结果。
    root.path = normalizeCloudPath(path)
  }

  // 非根目录只知道 ID 时，内部以 / 拼接，输出时去掉前导 /，避免冒充云盘根路径。
  const relativePaths = root.fileId !== '/' && root.path === '/'
  const queue = [{ fileId: root.fileId, path: root.path, depth: 0 }]
  const matches = []
  let scannedDirs = 0
  let pages = 0
  let truncated = false

  while (queue.length > 0 && pages < MAX_SEARCH_PAGES && matches.length < safeResults) {
    const current = queue.shift()
    scannedDirs += 1
    let cursor = ''
    const cursors = new Set()
    while (true) {
      if (signal?.aborted) throw signal.reason ?? new Error('搜索已取消')
      if (pages >= MAX_SEARCH_PAGES || cursors.size >= MAX_FOLDER_PAGES || cursors.has(cursor)) {
        truncated = true
        break
      }
      cursors.add(cursor)
      pages += 1
      const listed = await listFolder({
        authorization,
        parentFileId: current.fileId,
        pageCursor: cursor,
        pageSize: DEFAULT_PAGE_SIZE,
        parentPath: current.path,
        signal,
        fetchImpl,
      })
      for (const [index, item] of listed.items.entries()) {
        if (item.type === 'folder' && current.depth < safeDepth) {
          if (scannedDirs + queue.length < safeDirs) {
            queue.push({ fileId: item.fileId, path: item.path, depth: current.depth + 1 })
          } else {
            truncated = true
          }
        }
        if (item.name.toLowerCase().includes(needle)) {
          matches.push(relativePaths ? { ...item, path: item.path.slice(1) } : item)
          if (matches.length >= safeResults) {
            if (index + 1 < listed.items.length || listed.nextPageCursor) truncated = true
            break
          }
        }
      }
      if (matches.length >= safeResults) break
      if (!listed.nextPageCursor) break
      cursor = listed.nextPageCursor
    }
  }

  if (queue.length > 0) truncated = true
  return { query: String(query).trim(), matches, scannedDirs, truncated }
}

/** 获取文件临时下载直链。 */
export async function getDownloadUrl({ authorization, fileId, path, signal, fetchImpl = fetch }) {
  let resolvedId = String(fileId ?? '').trim()
  let name = ''
  let size = 0
  let resolvedPath = ''
  if (!resolvedId) {
    if (!path) throw new Error('需要提供 fileId 或 path')
    const node = await resolveCloudPath({ authorization, path, signal, fetchImpl })
    if (node.type === 'folder') throw new Error(`"${node.path}" 是文件夹，不能获取文件下载链接`)
    resolvedId = node.fileId
    name = node.name
    size = node.size
    resolvedPath = node.path
  }
  const payload = await postDriveJson(`${ENDPOINTS.personal}/hcy/file/getDownloadUrl`, {
    authorization,
    body: { fileId: resolvedId },
    signal,
    fetchImpl,
  })
  const data = payload?.data || {}
  const cdnUrl = String(data.cdnUrl ?? '')
  const directUrl = String(data.url ?? '')
  const url = cdnUrl && data.cdnSwitch ? cdnUrl : (directUrl || cdnUrl)
  if (!url) throw new UpstreamError('云盘接口未返回可用下载地址', { body: JSON.stringify(payload).slice(0, 500) })
  return { fileId: resolvedId, name, size, path: resolvedPath, url: assertSafeHttpUrl(url, '下载地址') }
}

/** 从响应流按上限读取字节，超限时立即取消底层流避免 OOM。 */
async function readResponseBounded(response, maxBytes) {
  if (!response.body || typeof response.body.getReader !== 'function') {
    const buf = Buffer.from(await response.arrayBuffer())
    return { buffer: buf.subarray(0, maxBytes), truncated: buf.length > maxBytes, totalRead: buf.length }
  }
  const reader = response.body.getReader()
  const chunks = []
  let total = 0
  let truncated = false
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      const piece = Buffer.from(value)
      if (total + piece.length > maxBytes) {
        const remain = maxBytes - total
        if (remain > 0) chunks.push(piece.subarray(0, remain))
        total += Math.max(0, remain)
        truncated = true
        await reader.cancel().catch(() => {})
        break
      }
      chunks.push(piece)
      total += piece.length
    }
  } finally {
    reader.releaseLock?.()
  }
  return { buffer: Buffer.concat(chunks), truncated, totalRead: total }
}

/** 从下载直链读取有界字节流。 */
async function fetchBoundedBytes(url, { maxBytes, signal, fetchImpl = fetch }) {
  const response = await fetchImpl(url, { method: 'GET', signal })
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw new UpstreamError(`下载文件失败：HTTP ${response.status} ${detail.slice(0, 120)}`, { status: response.status })
  }
  const contentLength = Number(response.headers?.get?.('content-length') || 0)
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    await response.body?.cancel?.().catch(() => {})
    return { oversized: true, contentLength }
  }
  return readResponseBounded(response, maxBytes)
}

/** 读取云盘里的文本文件内容（默认上限 64 KB，拒绝明显二进制文件）。 */
export async function readDriveTextFile({
  authorization,
  fileId,
  path,
  maxBytes = DEFAULT_MAX_TEXT_BYTES,
  signal,
  fetchImpl = fetch,
}) {
  const limit = Math.min(512 * 1024, Math.max(1024, Math.trunc(Number(maxBytes) || DEFAULT_MAX_TEXT_BYTES)))
  const link = await getDownloadUrl({ authorization, fileId, path, signal, fetchImpl })
  const result = await fetchBoundedBytes(link.url, { maxBytes: limit, signal, fetchImpl })
  if (result.oversized) {
    const rangeRes = await fetchImpl(link.url, {
      method: 'GET',
      headers: { range: `bytes=0-${limit - 1}` },
      signal,
    })
    if (!rangeRes.ok && rangeRes.status !== 206) {
      await rangeRes.body?.cancel?.().catch(() => {})
      throw new Error(`文件过大（${formatBytes(result.contentLength)}），请改用 download 下载到本地`)
    }
    const bounded = await readResponseBounded(rangeRes, limit)
    const sample = bounded.buffer.subarray(0, limit)
    if (sample.subarray(0, 4096).includes(0)) {
      throw new Error('目标文件看起来是二进制文件，无法作为文本直接读取，请改用 download 下载到本地')
    }
    return {
      fileId: link.fileId,
      name: link.name,
      path: link.path,
      size: result.contentLength || link.size,
      truncated: true,
      text: sample.toString('utf8'),
    }
  }
  const buf = result.buffer.subarray(0, limit)
  if (buf.subarray(0, 4096).includes(0)) {
    throw new Error('目标文件看起来是二进制文件，无法作为文本直接读取，请改用 download 下载到本地')
  }
  return {
    fileId: link.fileId,
    name: link.name,
    path: link.path,
    size: link.size || result.totalRead,
    truncated: result.truncated,
    text: buf.toString('utf8'),
  }
}

/** FileHandle.write 可能只写入一部分；不得把接收字节数当作落盘字节数。 */
async function writeDownloadBody(response, handle, limit, signal) {
  let total = 0
  async function writeChunk(chunk) {
    if (total + chunk.length > limit) {
      throw new Error(`文件内容超过下载上限（${formatBytes(limit)}），已中止保存`)
    }
    let offset = 0
    while (offset < chunk.length) {
      signal?.throwIfAborted()
      const remaining = chunk.length - offset
      const { bytesWritten } = await handle.write(chunk, offset, remaining)
      if (!Number.isInteger(bytesWritten) || bytesWritten <= 0 || bytesWritten > remaining) {
        throw new Error('下载文件写入不完整，已中止保存')
      }
      offset += bytesWritten
      total += bytesWritten
    }
  }

  signal?.throwIfAborted()
  if (!response.body?.getReader) {
    await writeChunk(Buffer.from(await response.arrayBuffer()))
    return total
  }
  const reader = response.body.getReader()
  const onAbort = () => { void reader.cancel(signal.reason).catch(() => {}) }
  signal?.addEventListener('abort', onAbort, { once: true })
  try {
    while (true) {
      signal?.throwIfAborted()
      const { done, value } = await reader.read()
      if (done) break
      await writeChunk(value)
    }
    return total
  } finally {
    signal?.removeEventListener('abort', onAbort)
    reader.releaseLock()
  }
}

/** 默认独占创建；覆盖时先完整写入同目录临时文件，最后一次性替换目标。 */
export async function downloadDriveFile({
  authorization,
  fileId,
  path,
  destPath,
  maxBytes = DEFAULT_MAX_DOWNLOAD_BYTES,
  overwrite = false,
  signal,
  fetchImpl = fetch,
}) {
  if (!destPath || !String(destPath).trim()) throw new Error('需要指定本地保存路径 destPath')
  const limit = Math.min(MAX_DOWNLOAD_BYTES, Math.max(1, Math.trunc(Number(maxBytes) || DEFAULT_MAX_DOWNLOAD_BYTES)))
  const target = resolve(String(destPath).trim())
  signal?.throwIfAborted()
  const link = await getDownloadUrl({ authorization, fileId, path, signal, fetchImpl })
  const output = overwrite ? resolve(dirname(target), `.mcloud-${randomBytes(16).toString('hex')}.part`) : target
  const response = await fetchImpl(link.url, { method: 'GET', headers: { 'accept-encoding': 'identity' }, signal })
  let handle
  let createdFile = false
  try {
    signal?.throwIfAborted()
    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      throw new UpstreamError(`下载文件失败：HTTP ${response.status} ${detail.slice(0, 120)}`, { status: response.status })
    }
    if (response.status === 206 || response.status === 204 || response.status === 205) {
      throw new Error(`下载响应不完整（HTTP ${response.status}），已中止保存`)
    }
    // fetch 可能自动解压，此时 Content-Length 是压缩后的传输长度，不是文件大小。
    const encoding = response.headers?.get?.('content-encoding')?.toLowerCase()
    const contentLength = !encoding || encoding === 'identity'
      ? Number(response.headers?.get?.('content-length') ?? NaN)
      : NaN
    const knownSize = Math.max(link.size, Number.isFinite(contentLength) ? contentLength : 0)
    if (knownSize > limit) {
      throw new Error(`文件大小（${formatBytes(knownSize)}）超过下载上限（${formatBytes(limit)}）`)
    }

    await mkdir(dirname(target), { recursive: true })
    try {
      handle = await open(output, 'wx', overwrite ? 0o600 : 0o666)
      createdFile = true
    } catch (error) {
      if (!overwrite && error?.code === 'EEXIST') {
        throw new Error(`本地目标文件已存在，拒绝覆盖（如需覆盖请显式传 overwrite: true）：${target}`)
      }
      throw error
    }

    const total = await writeDownloadBody(response, handle, limit, signal)
    signal?.throwIfAborted()
    for (const expected of [contentLength, link.size || NaN]) {
      if (Number.isFinite(expected) && total !== expected) {
        throw new Error(`下载文件不完整：预期 ${expected} 字节，实际 ${total} 字节，已中止保存`)
      }
    }
    await handle.sync()
    await handle.close()
    handle = undefined
    signal?.throwIfAborted()
    if (overwrite) await rename(output, target)
    return {
      fileId: link.fileId,
      name: link.name || basename(target),
      path: link.path,
      size: total,
      savedPath: target,
    }
  } catch (error) {
    void response.body?.cancel?.().catch(() => {})
    if (handle) await handle.close().catch(() => {})
    if (createdFile) await unlink(output).catch(() => {})
    throw error
  }
}

/** 直接上传字节缓冲区到移动云盘指定目录（供本地文件与面板浏览器上传共用）。 */
export async function uploadDriveBuffer({
  authorization,
  data,
  fileName,
  remoteDir = '/',
  parentFileId,
  renameMode = 'auto_rename',
  signal,
  fetchImpl = fetch,
}) {
  const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data ?? [])
  if (!buffer.length) throw new Error('要上传的文件内容为空')
  const cleanName = String(fileName ?? '').trim()
  if (!cleanName) throw new Error('文件名不能为空')
  if (hasPathSeparator(cleanName)) throw new Error(`文件名不能包含路径分隔符：${cleanName}`)

  let targetParentId = String(parentFileId ?? '').trim()
  let targetParentPath = ''
  if (!targetParentId) {
    const dirNode = await resolveCloudPath({ authorization, path: remoteDir || '/', signal, fetchImpl })
    if (dirNode.type !== 'folder') throw new Error(`目标目录 "${dirNode.path}" 不是文件夹`)
    targetParentId = dirNode.fileId
    targetParentPath = dirNode.path
  }

  const size = buffer.length
  const contentHash = createHash('sha256').update(buffer).digest('hex')
  const partCount = Math.max(1, Math.ceil(size / UPLOAD_PART_SIZE))
  const partInfos = []
  for (let i = 0; i < partCount; i += 1) {
    const partOffset = i * UPLOAD_PART_SIZE
    const partSize = Math.min(UPLOAD_PART_SIZE, size - partOffset)
    partInfos.push({
      partNumber: i + 1,
      partSize,
      parallelHashCtx: { partOffset },
    })
  }

  const safeRenameMode = RENAME_MODE_ALLOWED.has(renameMode) ? renameMode : 'auto_rename'
  const created = await postDriveJson(`${ENDPOINTS.personal}/hcy/file/create`, {
    authorization,
    body: {
      parentFileId: targetParentId,
      name: cleanName,
      type: 'file',
      size,
      contentType: 'application/octet-stream',
      contentHashAlgorithm: 'SHA256',
      contentHash,
      parallelUpload: false,
      partInfos: partInfos.slice(0, 100),
      fileRenameMode: safeRenameMode,
    },
    signal,
    fetchImpl,
  })

  const createdData = created.data || {}
  let fileId = String(createdData.fileId ?? '')
  let uploadId = String(createdData.uploadId ?? '')
  const rapid = !!createdData.rapidUpload || !!createdData.exist

  if (!rapid) {
    const uploadedParts = Array.isArray(createdData.partInfos) ? createdData.partInfos : []
    if (!uploadedParts.length) {
      throw new UpstreamError('云盘上传接口既未秒传也未返回分片上传地址')
    }
    for (let i = 0; i < partInfos.length; i += 1) {
      let partTarget = uploadedParts.find((entry) => Number(entry?.partNumber) === i + 1)
      if (!partTarget && i >= 100) {
        const batch = partInfos.slice(i, i + 100)
        const more = await postDriveJson(`${ENDPOINTS.personal}/hcy/file/getUploadUrl`, {
          authorization,
          body: { fileId, uploadId, partInfos: batch },
          signal,
          fetchImpl,
        })
        const moreParts = Array.isArray(more?.data?.partInfos) ? more.data.partInfos : []
        uploadedParts.push(...moreParts)
        partTarget = uploadedParts.find((entry) => Number(entry?.partNumber) === i + 1)
      }
      const uploadUrl = String(partTarget?.uploadUrl || partTarget?.url || '')
      if (!uploadUrl) throw new UpstreamError(`缺少第 ${i + 1} 个分片的上传地址`)
      if (!uploadId && partTarget?.uploadId) uploadId = String(partTarget.uploadId)
      if (!fileId && partTarget?.fileId) fileId = String(partTarget.fileId)
      const sliceStart = partInfos[i].parallelHashCtx.partOffset
      const sliceEnd = sliceStart + partInfos[i].partSize
      const put = await fetchImpl(uploadUrl, {
        method: 'PUT',
        headers: { 'content-type': 'application/octet-stream' },
        body: buffer.subarray(sliceStart, sliceEnd),
        signal,
      })
      if (!put.ok) {
        const detail = await put.text().catch(() => '')
        throw new UpstreamError(`分片 ${i + 1} 上传失败：HTTP ${put.status} ${detail.slice(0, 120)}`, { status: put.status })
      }
    }
    await postDriveJson(`${ENDPOINTS.personal}/hcy/file/complete`, {
      authorization,
      body: { fileId, uploadId, contentHash, contentHashAlgorithm: 'SHA256', size },
      signal,
      fetchImpl,
    })
  }

  if (!fileId) throw new UpstreamError('上传完成但接口未返回 fileId')
  const finalName = String(createdData.fileName || createdData.name || cleanName)
  return {
    fileId,
    name: finalName,
    size,
    rapid,
    parentFileId: targetParentId,
    path: targetParentPath ? joinCloudPath(targetParentPath, finalName) : '',
  }
}

/** 流式计算本地文件的 SHA-256，避免一次性读入内存。 */
function sha256File(filePath, signal) {
  return new Promise((resolvePromise, rejectPromise) => {
    const hash = createHash('sha256')
    const stream = createReadStream(filePath)
    const onAbort = () => {
      stream.destroy(signal?.reason ?? new Error('上传已取消'))
    }
    if (signal?.aborted) {
      stream.destroy()
      rejectPromise(signal.reason ?? new Error('上传已取消'))
      return
    }
    signal?.addEventListener?.('abort', onAbort, { once: true })
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', (error) => {
      signal?.removeEventListener?.('abort', onAbort)
      rejectPromise(error)
    })
    stream.on('end', () => {
      signal?.removeEventListener?.('abort', onAbort)
      resolvePromise(hash.digest('hex'))
    })
  })
}

/** 上传本地文件到移动云盘指定目录（流式哈希 + 按分片读取上传，避免大文件 OOM）。 */
export async function uploadDriveFile({
  authorization,
  localPath,
  remoteDir = '/',
  parentFileId,
  remoteName,
  renameMode = 'auto_rename',
  signal,
  fetchImpl = fetch,
}) {
  const rawLocal = String(localPath ?? '').trim()
  if (!rawLocal) throw new Error('需要指定本地文件路径 localPath')
  const resolvedLocal = resolve(rawLocal)
  const info = await stat(resolvedLocal)
  if (!info.isFile()) throw new Error(`不是普通文件：${resolvedLocal}`)
  const size = info.size
  if (!size) throw new Error(`要上传的文件是空的：${resolvedLocal}`)
  if (size > MAX_LOCAL_UPLOAD_BYTES) {
    throw new Error(`本地文件过大（${formatBytes(size)}），超过单文件上传上限（${formatBytes(MAX_LOCAL_UPLOAD_BYTES)}）`)
  }
  const cleanName = String(remoteName ?? '').trim() || basename(resolvedLocal)
  if (hasPathSeparator(cleanName)) throw new Error(`文件名不能包含路径分隔符：${cleanName}`)

  let targetParentId = String(parentFileId ?? '').trim()
  let targetParentPath = ''
  if (!targetParentId) {
    const dirNode = await resolveCloudPath({ authorization, path: remoteDir || '/', signal, fetchImpl })
    if (dirNode.type !== 'folder') throw new Error(`目标目录 "${dirNode.path}" 不是文件夹`)
    targetParentId = dirNode.fileId
    targetParentPath = dirNode.path
  }

  const contentHash = await sha256File(resolvedLocal, signal)
  const partCount = Math.max(1, Math.ceil(size / UPLOAD_PART_SIZE))
  const partInfos = []
  for (let i = 0; i < partCount; i += 1) {
    const partOffset = i * UPLOAD_PART_SIZE
    const partSize = Math.min(UPLOAD_PART_SIZE, size - partOffset)
    partInfos.push({
      partNumber: i + 1,
      partSize,
      parallelHashCtx: { partOffset },
    })
  }

  const safeRenameMode = RENAME_MODE_ALLOWED.has(renameMode) ? renameMode : 'auto_rename'
  const created = await postDriveJson(`${ENDPOINTS.personal}/hcy/file/create`, {
    authorization,
    body: {
      parentFileId: targetParentId,
      name: cleanName,
      type: 'file',
      size,
      contentType: 'application/octet-stream',
      contentHashAlgorithm: 'SHA256',
      contentHash,
      parallelUpload: false,
      partInfos: partInfos.slice(0, 100),
      fileRenameMode: safeRenameMode,
    },
    signal,
    fetchImpl,
  })

  const createdData = created.data || {}
  let fileId = String(createdData.fileId ?? '')
  let uploadId = String(createdData.uploadId ?? '')
  const rapid = !!createdData.rapidUpload || !!createdData.exist

  if (!rapid) {
    const uploadedParts = Array.isArray(createdData.partInfos) ? createdData.partInfos : []
    if (!uploadedParts.length) {
      throw new UpstreamError('云盘上传接口既未秒传也未返回分片上传地址')
    }
    const handle = await open(resolvedLocal, 'r')
    try {
      for (let i = 0; i < partInfos.length; i += 1) {
        let partTarget = uploadedParts.find((entry) => Number(entry?.partNumber) === i + 1)
        if (!partTarget && i >= 100) {
          const batch = partInfos.slice(i, i + 100)
          const more = await postDriveJson(`${ENDPOINTS.personal}/hcy/file/getUploadUrl`, {
            authorization,
            body: { fileId, uploadId, partInfos: batch },
            signal,
            fetchImpl,
          })
          const moreParts = Array.isArray(more?.data?.partInfos) ? more.data.partInfos : []
          uploadedParts.push(...moreParts)
          partTarget = uploadedParts.find((entry) => Number(entry?.partNumber) === i + 1)
        }
        const uploadUrl = assertSafeHttpUrl(partTarget?.uploadUrl || partTarget?.url || '', `第 ${i + 1} 个分片上传地址`)
        if (!uploadId && partTarget?.uploadId) uploadId = String(partTarget.uploadId)
        if (!fileId && partTarget?.fileId) fileId = String(partTarget.fileId)
        const partOffset = partInfos[i].parallelHashCtx.partOffset
        const partSize = partInfos[i].partSize
        const chunk = Buffer.allocUnsafe(partSize)
        const { bytesRead } = await handle.read(chunk, 0, partSize, partOffset)
        const put = await fetchImpl(uploadUrl, {
          method: 'PUT',
          headers: { 'content-type': 'application/octet-stream' },
          body: chunk.subarray(0, bytesRead),
          signal,
        })
        if (!put.ok) {
          const detail = await put.text().catch(() => '')
          throw new UpstreamError(`分片 ${i + 1} 上传失败：HTTP ${put.status} ${detail.slice(0, 120)}`, { status: put.status })
        }
      }
    } finally {
      await handle.close().catch(() => {})
    }
    await postDriveJson(`${ENDPOINTS.personal}/hcy/file/complete`, {
      authorization,
      body: { fileId, uploadId, contentHash, contentHashAlgorithm: 'SHA256', size },
      signal,
      fetchImpl,
    })
  }

  if (!fileId) throw new UpstreamError('上传完成但接口未返回 fileId')
  const finalName = String(createdData.fileName || createdData.name || cleanName)
  return {
    fileId,
    name: finalName,
    size,
    rapid,
    parentFileId: targetParentId,
    path: targetParentPath ? joinCloudPath(targetParentPath, finalName) : '',
  }
}

/** 在云盘创建文件夹。 */
export async function createDriveFolder({
  authorization,
  name,
  parentPath = '/',
  parentFileId,
  renameMode = 'auto_rename',
  signal,
  fetchImpl = fetch,
}) {
  const folderName = String(name ?? '').trim()
  if (!folderName) throw new Error('文件夹名称不能为空')
  if (hasPathSeparator(folderName)) throw new Error(`文件夹名称不能包含路径分隔符：${folderName}`)

  let targetParentId = String(parentFileId ?? '').trim()
  let resolvedParentPath = ''
  if (!targetParentId) {
    const dirNode = await resolveCloudPath({ authorization, path: parentPath || '/', signal, fetchImpl })
    if (dirNode.type !== 'folder') throw new Error(`父目录 "${dirNode.path}" 不是文件夹`)
    targetParentId = dirNode.fileId
    resolvedParentPath = dirNode.path
  }
  const safeRenameMode = RENAME_MODE_ALLOWED.has(renameMode) ? renameMode : 'auto_rename'
  const payload = await postDriveJson(`${ENDPOINTS.personal}/hcy/file/create`, {
    authorization,
    body: {
      parentFileId: targetParentId,
      name: folderName,
      description: '',
      type: 'folder',
      fileRenameMode: safeRenameMode,
    },
    signal,
    fetchImpl,
  })
  const data = payload?.data || {}
  const finalName = String(data.fileName || data.name || folderName)
  return {
    fileId: String(data.fileId ?? ''),
    name: finalName,
    parentFileId: targetParentId,
    path: resolvedParentPath ? joinCloudPath(resolvedParentPath, finalName) : '',
  }
}

/** 重命名云盘文件或文件夹。 */
export async function renameDriveItem({ authorization, fileId, path, newName, signal, fetchImpl = fetch }) {
  const nextName = String(newName ?? '').trim()
  if (!nextName) throw new Error('新名称 newName 不能为空')
  if (hasPathSeparator(nextName)) throw new Error(`新名称不能包含路径分隔符：${nextName}`)
  let targetId = String(fileId ?? '').trim()
  if (!targetId) {
    if (!path) throw new Error('需要提供 fileId 或 path')
    const node = await resolveCloudPath({ authorization, path, signal, fetchImpl })
    if (node.fileId === '/') throw new Error('不能重命名云盘根目录')
    targetId = node.fileId
  }
  await postDriveJson(`${ENDPOINTS.personal}/hcy/file/update`, {
    authorization,
    body: { fileId: targetId, name: nextName, description: '' },
    signal,
    fetchImpl,
  })
  return { fileId: targetId, name: nextName }
}

async function resolveTargetIds({ authorization, fileIds, paths, signal, fetchImpl }) {
  const ids = []
  if (Array.isArray(fileIds)) {
    for (const id of fileIds) {
      const trimmed = String(id ?? '').trim()
      if (trimmed) ids.push(trimmed)
    }
  }
  if (Array.isArray(paths)) {
    for (const entry of paths) {
      const trimmed = String(entry ?? '').trim()
      if (!trimmed) continue
      const node = await resolveCloudPath({ authorization, path: trimmed, signal, fetchImpl })
      if (node.fileId === '/') throw new Error('不能对云盘根目录执行该操作')
      ids.push(node.fileId)
    }
  }
  const unique = [...new Set(ids)]
  if (!unique.length) throw new Error('至少需要提供一个 fileId 或 path')
  return unique
}

async function resolveDestinationFolder({ authorization, toParentFileId, toParentPath, signal, fetchImpl }) {
  const rawId = String(toParentFileId ?? '').trim()
  if (rawId) return { fileId: rawId, path: '' }
  if (!toParentPath) throw new Error('需要指定目标目录 toParentFileId 或 toParentPath')
  const node = await resolveCloudPath({ authorization, path: toParentPath, signal, fetchImpl })
  if (node.type !== 'folder') throw new Error(`目标路径 "${node.path}" 不是文件夹`)
  return { fileId: node.fileId, path: node.path }
}

/** 批量移动云盘文件或文件夹。 */
export async function moveDriveItems({
  authorization,
  fileIds,
  paths,
  toParentFileId,
  toParentPath,
  signal,
  fetchImpl = fetch,
}) {
  const ids = await resolveTargetIds({ authorization, fileIds, paths, signal, fetchImpl })
  const dst = await resolveDestinationFolder({ authorization, toParentFileId, toParentPath, signal, fetchImpl })
  await postDriveJson(`${ENDPOINTS.personal}/hcy/file/batchMove`, {
    authorization,
    body: { fileIds: ids, toParentFileId: dst.fileId },
    signal,
    fetchImpl,
  })
  return { fileIds: ids, toParentFileId: dst.fileId, toParentPath: dst.path }
}

/** 批量复制云盘文件或文件夹。 */
export async function copyDriveItems({
  authorization,
  fileIds,
  paths,
  toParentFileId,
  toParentPath,
  signal,
  fetchImpl = fetch,
}) {
  const ids = await resolveTargetIds({ authorization, fileIds, paths, signal, fetchImpl })
  const dst = await resolveDestinationFolder({ authorization, toParentFileId, toParentPath, signal, fetchImpl })
  await postDriveJson(`${ENDPOINTS.personal}/hcy/file/batchCopy`, {
    authorization,
    body: { fileIds: ids, toParentFileId: dst.fileId },
    signal,
    fetchImpl,
  })
  return { fileIds: ids, toParentFileId: dst.fileId, toParentPath: dst.path }
}

/** 批量移入回收站（安全可恢复，不做永久删除）。 */
export async function trashDriveItems({ authorization, fileIds, paths, signal, fetchImpl = fetch }) {
  const ids = await resolveTargetIds({ authorization, fileIds, paths, signal, fetchImpl })
  await postDriveJson(`${ENDPOINTS.personal}/hcy/recyclebin/batchTrash`, {
    authorization,
    body: { fileIds: ids },
    signal,
    fetchImpl,
  })
  return { trashedIds: ids }
}

/** 列出回收站条目（支持游标翻页）。 */
export async function listRecycleBin({
  authorization,
  pageCursor = '',
  pageSize = DEFAULT_PAGE_SIZE,
  signal,
  fetchImpl = fetch,
}) {
  const safePageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.trunc(Number(pageSize) || DEFAULT_PAGE_SIZE)))
  const cursor = String(pageCursor ?? '').trim()
  const payload = await postDriveJson(`${ENDPOINTS.personal}/hcy/recyclebin/list`, {
    authorization,
    body: {
      pageInfo: {
        pageSize: safePageSize,
        pageCursor: cursor || null,
      },
    },
    signal,
    fetchImpl,
  })
  const data = payload?.data || {}
  const rawItems = Array.isArray(data.items) ? data.items : []
  const items = rawItems
    .map((item) => {
      const isFolder = item?.type === 'folder'
      const remainingRaw = Number(item?.remainingTime)
      return {
        fileId: String(item?.fileId ?? ''),
        name: String(item?.name ?? ''),
        type: isFolder ? 'folder' : 'file',
        size: isFolder ? 0 : Math.max(0, Number(item?.size) || 0),
        trashedAt: String(item?.trashedAt ?? ''),
        remainingDays: Number.isFinite(remainingRaw) && remainingRaw >= 0 ? Math.trunc(remainingRaw) : null,
      }
    })
    .filter((item) => item.fileId)
  return {
    items,
    nextPageCursor: String(data.nextPageCursor ?? ''),
  }
}

/** 批量还原回收站中的文件或文件夹到原路径（单次最多 100 项）。 */
export async function restoreRecycleBinItems({ authorization, fileIds, signal, fetchImpl = fetch }) {
  const list = Array.isArray(fileIds) ? fileIds : [fileIds]
  const unique = [...new Set(list.map((id) => String(id ?? '').trim()).filter((id) => id && id !== '/'))]
  if (!unique.length) throw new Error('至少需要提供一个待还原的回收站 fileId')
  if (unique.length > 100) throw new Error(`单次最多还原 100 个回收站条目，当前传入 ${unique.length} 个`)
  await postDriveJson(`${ENDPOINTS.personal}/hcy/recyclebin/batchRestore`, {
    authorization,
    body: { fileIds: unique },
    signal,
    fetchImpl,
  })
  return { restoredIds: unique }
}

const OUTLINK_PATH_PREFIX = '/orchestration/personalCloud-rebuild/outlink/v1.0'
const SHARE_EXPIRY_ALLOWED = new Set([0, 1, 7])

function resolveAccountPhone(authorization) {
  const normalized = normalizeCredential(authorization)
  const account = normalized.ok ? String(normalized.credential.account || '').trim() : ''
  if (!account) throw new Error('无法从当前令牌中解析账号手机号，分享接口需要手机号标识')
  return account
}

function assertOutlinkResult(payload) {
  const result = payload?.data?.result
  if (!result || typeof result !== 'object') return
  const code = String(result.resultCode ?? '').trim()
  if (code && code !== '0' && code !== '0000') {
    throw new UpstreamError(String(result.resultDesc || payload?.message || `分享接口错误（${code}）`), {
      code,
      body: JSON.stringify(payload).slice(0, 1000),
    })
  }
}

function parseIntLoose(value) {
  if (value === null || value === undefined || value === '') return 0
  const parsed = Number.parseInt(String(value).trim(), 10)
  return Number.isFinite(parsed) ? parsed : 0
}

/** 从完整分享链接或裸 linkId 中提取 linkId。 */
export function normalizeShareLinkId(input) {
  const raw = String(input ?? '').trim()
  if (!raw) return ''
  const urlMatch = /(?:\/w\/i\/|\/s\/)([A-Za-z0-9_-]{6,64})(?:[?#].*)?$/.exec(raw)
  if (urlMatch) return urlMatch[1]
  return raw
}

/**
 * 创建云盘分享外链（支持单/多文件与文件夹、可选提取码、有效期 0=永久 / 1=1天 / 7=7天）。
 * 注意：139 外链网关要求文件夹放入 `caIDLst`，文件放入 `coIDLst`，单次上限 50 项。
 */
export async function createShareLink({
  authorization,
  paths,
  fileIds,
  folderIds,
  name = '',
  encrypted = true,
  expiresDays = 7,
  viewers = [],
  signal,
  fetchImpl = fetch,
}) {
  const account = resolveAccountPhone(authorization)
  const days = Number(expiresDays ?? 7)
  if (!SHARE_EXPIRY_ALLOWED.has(days)) {
    throw new Error(`分享有效期仅支持 0（永久）、1（1天）或 7（7天），当前传入 ${expiresDays}`)
  }
  const caSet = new Set()
  const coSet = new Set()
  let firstResolvedName = ''

  if (Array.isArray(folderIds)) {
    for (const id of folderIds) {
      const trimmed = String(id ?? '').trim()
      if (trimmed && trimmed !== '/') caSet.add(trimmed)
    }
  }
  if (Array.isArray(fileIds)) {
    for (const id of fileIds) {
      const trimmed = String(id ?? '').trim()
      if (trimmed && trimmed !== '/') coSet.add(trimmed)
    }
  }
  if (Array.isArray(paths)) {
    for (const entry of paths) {
      const trimmed = String(entry ?? '').trim()
      if (!trimmed) continue
      const node = await resolveCloudPath({ authorization, path: trimmed, signal, fetchImpl })
      if (node.fileId === '/') throw new Error('不能直接分享云盘根目录')
      if (!firstResolvedName) firstResolvedName = node.name
      if (node.type === 'folder') caSet.add(node.fileId)
      else coSet.add(node.fileId)
    }
  }

  const caIDLst = [...caSet]
  const coIDLst = [...coSet]
  const total = caIDLst.length + coIDLst.length
  if (total === 0) throw new Error('至少需要提供一个待分享的文件或文件夹（paths / fileIds / folderIds）')
  if (total > 50) throw new Error(`单次分享最多支持 50 个对象，当前传入 ${total} 个`)

  const viewerLst = Array.isArray(viewers)
    ? viewers.map((v) => String(v ?? '').trim()).filter(Boolean)
    : []
  const pubType = viewerLst.length > 0 ? 2 : 1
  const dedicatedName = String(name ?? '').trim() || firstResolvedName || '云盘分享'

  const reqBody = {
    subLinkType: 0,
    encrypt: encrypted ? 1 : 0,
    caIDLst,
    coIDLst,
    pubType,
    dedicatedName,
    ...(days > 0 ? { period: days } : {}),
    periodUnit: 1,
    viewerLst,
    extInfo: { isWatermark: 0, shareChannel: '3001' },
    commonAccountInfo: { account, accountType: 1 },
  }

  const payload = await postDriveJson(`${ENDPOINTS.orch}${OUTLINK_PATH_PREFIX}/getOutLink`, {
    authorization,
    body: { getOutLinkReq: reqBody },
    signal,
    fetchImpl,
  })
  assertOutlinkResult(payload)
  const set = payload?.data?.getOutLinkRes?.getOutLinkResSet
  const first = Array.isArray(set) ? set[0] : null
  const linkId = String(first?.linkID ?? '').trim()
  const url = String(first?.linkUrl ?? '').trim()
  if (!linkId && !url) {
    throw new UpstreamError(String(payload?.data?.result?.resultDesc || payload?.message || '分享接口未返回链接'))
  }
  return {
    linkId,
    url,
    objId: String(first?.objID ?? ''),
    passwd: String(first?.passwd ?? ''),
    name: dedicatedName,
    encrypted: Boolean(encrypted),
    expiresDays: days,
    friendsOnly: pubType === 2,
  }
}

/** 列出我的分享外链（kind: 'sent' 发出的 / 'received' 收到的）。 */
export async function listShareLinks({
  authorization,
  kind = 'sent',
  start = 1,
  end = 100,
  signal,
  fetchImpl = fetch,
}) {
  const account = resolveAccountPhone(authorization)
  const qryType = kind === 'received' ? 2 : 1
  const bNum = Math.max(1, Math.trunc(Number(start) || 1))
  const eNum = Math.max(bNum, Math.min(bNum + 199, Math.trunc(Number(end) || 100)))
  const payload = await postDriveJson(`${ENDPOINTS.orch}${OUTLINK_PATH_PREFIX}/getOutLinkList`, {
    authorization,
    body: {
      getOutLinkLstReq: {
        commonAccountInfo: { account, accountType: 1 },
        needSetAccount: true,
        srt: 0,
        srtDr: 0,
        bNum,
        eNum,
        qryType,
      },
    },
    signal,
    fetchImpl,
  })
  assertOutlinkResult(payload)
  const listData = payload?.data?.getOutLinkLstRes || {}
  const rawLinks = Array.isArray(listData.outLinks) ? listData.outLinks : []
  const items = rawLinks.map((entry) => ({
    linkId: String(entry?.linkID ?? ''),
    name: String(entry?.lkName ?? ''),
    url: String(entry?.url ?? ''),
    passwd: String(entry?.passwd ?? ''),
    encrypted: parseIntLoose(entry?.encrypt) !== 0,
    friendsOnly: parseIntLoose(entry?.pubType) === 2,
    objType: parseIntLoose(entry?.objType),
    downloads: parseIntLoose(entry?.dlTimes),
    saves: parseIntLoose(entry?.svTimes),
    browsing: parseIntLoose(entry?.brwTimes),
    createdAt: String(entry?.ctTime ?? ''),
    expiresAt: String(entry?.expireTime ?? ''),
    invalid: parseIntLoose(entry?.isOutLinkInvalid) !== 0,
    owner: String(entry?.owner ?? ''),
    sharedBy: String(entry?.shareAuthor ?? ''),
  })).filter((entry) => entry.linkId)
  return {
    kind: qryType === 2 ? 'received' : 'sent',
    count: parseIntLoose(listData.count),
    start: bNum,
    end: eNum,
    items,
  }
}

/** 取消（撤销）一条或多条分享外链（单次最多 50 条）。 */
export async function cancelShareLinks({ authorization, linkIds, signal, fetchImpl = fetch }) {
  const account = resolveAccountPhone(authorization)
  const list = Array.isArray(linkIds) ? linkIds : [linkIds]
  const unique = [...new Set(list.map(normalizeShareLinkId).filter(Boolean))]
  if (!unique.length) throw new Error('至少需要提供一个要取消的 linkId 或分享链接')
  if (unique.length > 50) throw new Error(`单次最多取消 50 条分享链接，当前传入 ${unique.length} 条`)
  const payload = await postDriveJson(`${ENDPOINTS.orch}${OUTLINK_PATH_PREFIX}/delOutLink`, {
    authorization,
    body: {
      delOutLinkReq: {
        commonAccountInfo: { account, accountType: 1 },
        linkIDs: unique,
      },
    },
    signal,
    fetchImpl,
  })
  assertOutlinkResult(payload)
  return { cancelledIds: unique }
}

export const CHAT_ATTACHMENTS_FOLDER = '/AI空间/AI助手/对话文件'

const PREVIEW_IMAGE_TYPES = Object.freeze({
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
})

const PREVIEW_TEXT_EXTS = new Set([
  '.txt', '.md', '.markdown', '.json', '.jsonl', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx',
  '.py', '.css', '.scss', '.html', '.htm', '.xml', '.yml', '.yaml', '.csv', '.tsv', '.log',
  '.sh', '.bash', '.ps1', '.bat', '.ini', '.conf', '.cfg', '.toml', '.sql', '.go', '.rs',
  '.java', '.kt', '.c', '.h', '.cpp', '.hpp', '.vue', '.svelte', '.gitignore',
])

/** 判断文件名是否支持面板在线预览（仅允许安全位图与文本/代码，不直接渲染 SVG 以防脚本注入）。 */
export function classifyPreviewFile(name = '') {
  const raw = String(name ?? '').trim().toLowerCase()
  const dot = raw.lastIndexOf('.')
  const ext = dot >= 0 ? raw.slice(dot) : ''
  if (ext && PREVIEW_IMAGE_TYPES[ext]) {
    return { kind: 'image', mediaType: PREVIEW_IMAGE_TYPES[ext] }
  }
  if (ext && PREVIEW_TEXT_EXTS.has(ext)) {
    return { kind: 'text', mediaType: 'text/plain; charset=utf-8' }
  }
  return { kind: 'unsupported', mediaType: '' }
}

/** 读取云盘文件在线预览数据（图片返回有界二进制，文本返回截断安全的 UTF-8 内容）。 */
export async function readDrivePreview({
  authorization,
  fileId,
  path,
  name = '',
  maxTextBytes = 128 * 1024,
  maxImageBytes = 10 * 1024 * 1024,
  signal,
  fetchImpl = fetch,
}) {
  const label = String(name || path || '').trim()
  const kindInfo = classifyPreviewFile(label)
  if (kindInfo.kind === 'unsupported') {
    return {
      kind: 'unsupported',
      fileId: String(fileId ?? ''),
      name: label,
      message: '暂不支持在线预览该格式文件，请点击下载查看。',
    }
  }
  if (kindInfo.kind === 'text') {
    const data = await readDriveTextFile({
      authorization,
      fileId,
      path,
      maxBytes: maxTextBytes,
      signal,
      fetchImpl,
    })
    return {
      kind: 'text',
      fileId: data.fileId,
      name: data.name || label,
      size: data.size,
      truncated: data.truncated,
      text: data.text,
    }
  }
  const limit = Math.min(16 * 1024 * 1024, Math.max(64 * 1024, Math.trunc(Number(maxImageBytes) || 10 * 1024 * 1024)))
  const link = await getDownloadUrl({ authorization, fileId, path, signal, fetchImpl })
  const fetched = await fetchBoundedBytes(link.url, { maxBytes: limit, signal, fetchImpl })
  if (fetched.oversized || fetched.truncated) {
    throw new Error(`图片超过在线预览上限（${formatBytes(limit)}），请直接下载查看`)
  }
  return {
    kind: 'image',
    fileId: link.fileId,
    name: link.name || label,
    mediaType: kindInfo.mediaType,
    size: fetched.buffer.length,
    buffer: fetched.buffer,
  }
}

/**
 * 扫描或清理灵犀对话自动上传的临时附件（`/AI空间/AI助手/对话文件`）。
 * 仅处理普通文件且只移入回收站，绝不做永久删除。
 */
export async function cleanupChatAttachments({
  authorization,
  olderThanDays = 0,
  dryRun = false,
  now = Date.now(),
  signal,
  fetchImpl = fetch,
}) {
  const days = Math.max(0, Number(olderThanDays) || 0)
  let folder
  try {
    folder = await resolveCloudPath({ authorization, path: CHAT_ATTACHMENTS_FOLDER, signal, fetchImpl })
  } catch (error) {
    if (/云盘路径不存在/.test(String(error?.message ?? ''))) {
      return {
        folderExists: false,
        folderPath: CHAT_ATTACHMENTS_FOLDER,
        olderThanDays: days,
        totalCount: 0,
        totalBytes: 0,
        totalText: '0 B',
        matchedCount: 0,
        matchedBytes: 0,
        matchedText: '0 B',
        trashedIds: [],
        truncated: false,
        items: [],
      }
    }
    throw error
  }
  if (folder.type !== 'folder') {
    throw new Error(`"${CHAT_ATTACHMENTS_FOLDER}" 不是文件夹`)
  }

  const files = []
  let cursor = ''
  const cursors = new Set()
  let truncated = false
  for (let page = 0; page < MAX_FOLDER_PAGES; page += 1) {
    if (signal?.aborted) throw signal.reason ?? new Error('操作已取消')
    cursors.add(cursor)
    const listed = await listFolder({
      authorization,
      parentFileId: folder.fileId,
      pageCursor: cursor,
      pageSize: DEFAULT_PAGE_SIZE,
      parentPath: CHAT_ATTACHMENTS_FOLDER,
      signal,
      fetchImpl,
    })
    for (const item of listed.items) {
      if (item.type === 'file') files.push(item)
    }
    if (!listed.nextPageCursor) break
    cursor = listed.nextPageCursor
    if (cursors.has(cursor) || page + 1 >= MAX_FOLDER_PAGES) {
      truncated = true
      break
    }
  }

  const cutoff = days > 0 ? now - days * 24 * 60 * 60 * 1000 : null
  const matched = cutoff === null
    ? files
    : files.filter((item) => {
      const ts = Date.parse(item.updatedAt || item.createdAt || '')
      return Number.isFinite(ts) && ts <= cutoff
    })

  const totalBytes = files.reduce((sum, item) => sum + (Number(item.size) || 0), 0)
  const matchedBytes = matched.reduce((sum, item) => sum + (Number(item.size) || 0), 0)
  const trashedIds = []
  if (!dryRun && matched.length > 0) {
    for (let i = 0; i < matched.length; i += 100) {
      const batch = matched.slice(i, i + 100).map((item) => item.fileId)
      const res = await trashDriveItems({ authorization, fileIds: batch, signal, fetchImpl })
      trashedIds.push(...(res.trashedIds || []))
    }
  }

  return {
    folderExists: true,
    folderPath: CHAT_ATTACHMENTS_FOLDER,
    olderThanDays: days,
    totalCount: files.length,
    totalBytes,
    totalText: formatBytes(totalBytes),
    matchedCount: matched.length,
    matchedBytes,
    matchedText: formatBytes(matchedBytes),
    trashedIds,
    truncated,
    items: matched.slice(0, 50).map((item) => ({
      fileId: item.fileId,
      name: item.name,
      size: item.size,
      updatedAt: item.updatedAt || item.createdAt,
    })),
  }
}
