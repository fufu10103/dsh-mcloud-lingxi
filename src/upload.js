/**
 * Attachments for the 灵犀 chat.
 *
 * The gateway's `attachment.fileList` accepts cloud-disk `fileId` values only:
 * base64 and external URLs are ignored, and there is no upload route on the
 * chat endpoint itself. A screenshot or a PDF therefore has to be uploaded into
 * the user's own cloud disk first, under the folder the app itself uses, and
 * only then referenced by id.
 *
 * Three details are load-bearing. The upload is a create/PUT/complete triplet
 * with a content hash; the same hash may come back as a rapid (deduplicated)
 * upload, in which case the PUT is skipped. The file name must carry a content
 * hash, because the disk deduplicates by name and would otherwise hand back an
 * unrelated earlier file. And only the current turn's files are attached —
 * history keeps a text placeholder, since re-uploading every screenshot on
 * every round would be both slow and littered with duplicates.
 */

import { createHash } from 'node:crypto'

import { resolveCloudPath } from './drive.js'
import { ENDPOINTS, postJson } from './wire.js'

/** Folder the cloud disk app itself uses for chat attachments. */
export const CHAT_FOLDER = '/AI空间/AI助手/对话文件'

/** `attachmentTypeList` discriminants: 3 for an image, 5 for a document. */
export const ATTACHMENT_KIND = Object.freeze({ image: 3, document: 5 })

const IMAGE_EXT_PATTERN = /\.(png|jpe?g|webp|gif|bmp)$/i
const CLOUD_FILE_REF_PATTERN = /\[mcloud-file:([^\]]+)\]/g

/** 构造一段可粘贴到灵犀对话里的云盘文件直引标记（零下载、零重复上传）。 */
export function formatCloudFileRef({ fileId = '', name = '', path = '', accountId = '' } = {}) {
  const parts = []
  const clean = (v) => String(v ?? '').replace(/[\r\n\]]+/g, '').trim()
  if (clean(fileId)) parts.push(`fileId=${clean(fileId)}`)
  if (clean(name)) parts.push(`name=${clean(name)}`)
  if (clean(path)) parts.push(`path=${clean(path)}`)
  if (clean(accountId)) parts.push(`account=${clean(accountId)}`)
  return parts.length ? `[mcloud-file:${parts.join(',')}]` : ''
}

/** 从当前轮文本块中提取 `[mcloud-file:...]` 云盘文件直引标记。 */
export function extractCloudFileRefs(content) {
  const refs = []
  for (const block of Array.isArray(content) ? content : []) {
    if (block?.type !== 'text' || typeof block.text !== 'string') continue
    CLOUD_FILE_REF_PATTERN.lastIndex = 0
    let match
    while ((match = CLOUD_FILE_REF_PATTERN.exec(block.text)) !== null) {
      const body = match[1].trim()
      if (!body) continue
      const entry = { fileId: '', name: '', path: '', accountId: '' }
      for (const token of body.split(',')) {
        const eq = token.indexOf('=')
        if (eq <= 0) continue
        const key = token.slice(0, eq).trim()
        const val = token.slice(eq + 1).trim()
        if (!val) continue
        if (key === 'fileId') entry.fileId = val
        else if (key === 'name') entry.name = val
        else if (key === 'path') entry.path = val
        else if (key === 'account') entry.accountId = val
      }
      if (entry.fileId || entry.path) refs.push(entry)
    }
  }
  return refs
}

const uploadCache = new Map()
const CACHE_TTL_MS = 6 * 60 * 60 * 1000
const CACHE_LIMIT = 200

function cacheKeyOf(authorization, contentHash) {
  const account = createHash('sha256').update(String(authorization ?? '')).digest('hex').slice(0, 16)
  return `${account}:${contentHash}`
}

function remember(key, record) {
  if (uploadCache.size >= CACHE_LIMIT) {
    const oldest = [...uploadCache.entries()].sort((left, right) => left[1].storedAt - right[1].storedAt)[0]
    if (oldest) uploadCache.delete(oldest[0])
  }
  uploadCache.set(key, { ...record, storedAt: Date.now() })
}

function recall(key) {
  const record = uploadCache.get(key)
  if (!record) return null
  if (Date.now() - record.storedAt > CACHE_TTL_MS) {
    uploadCache.delete(key)
    return null
  }
  return record
}

/**
 * Derive the upload name the gateway expects: a content hash plus the original
 * extension, so two different files can never collide under one name.
 *
 * @param data the file bytes.
 * @param originalName the name the user's file had, used only for its extension.
 * @returns the upload name.
 */
export function uploadName(data, originalName = '') {
  const hash = createHash('sha256').update(data).digest('hex').slice(0, 12)
  const extension = /\.([A-Za-z0-9]{1,8})$/.exec(originalName)
  return `ai_${hash}${extension ? `.${extension[1].toLowerCase()}` : ''}`
}

/**
 * Upload one file into the user's cloud disk and return its `fileId`.
 *
 * @param options the credential, the bytes, and the display name.
 * @returns the file id and name the chat request references.
 */
export async function uploadToCloud({
  authorization,
  data,
  name,
  mediaType = 'application/octet-stream',
  parentPath = CHAT_FOLDER,
  signal,
  fetchImpl = fetch,
}) {
  if (!data || !data.length) throw new Error('要上传的文件是空的')
  const size = data.length
  const contentHash = createHash('sha256').update(data).digest('hex')
  const fileName = name || uploadName(data, '')
  const key = cacheKeyOf(authorization, contentHash)

  const cached = recall(key)
  if (cached) return { fileId: cached.fileId, name: cached.name, size, rapid: true }

  const created = await postJson(`${ENDPOINTS.personal}/hcy/file/create`, {
    authorization,
    version: 'v1',
    signal,
    fetchImpl,
    body: {
      fileRenameMode: 'auto_rename',
      contentType: mediaType,
      type: 'file',
      name: fileName,
      size,
      contentHashAlgorithm: 'sha256',
      contentHash,
      parallelUpload: false,
      partInfos: [{ parallelHashCtx: { partOffset: 0 }, partNumber: 1, partSize: size }],
      parentPath,
    },
  })
  const createdData = created.data || {}
  let fileId = String(createdData.fileId ?? '')
  let uploadId = String(createdData.uploadId ?? '')
  const parts = Array.isArray(createdData.partInfos) ? createdData.partInfos : []
  const rapid = !!createdData.rapidUpload || !!createdData.exist

  if (!rapid) {
    const part = parts.find((candidate) => candidate && (candidate.uploadUrl || candidate.url)) || {}
    const uploadUrl = String(part.uploadUrl || part.url || '')
    if (!uploadUrl) throw new Error('上传接口没给 uploadUrl（既不是秒传，也没有分片地址）')
    if (!uploadId) uploadId = String(part.uploadId || createdData.uploadId || '')
    const put = await fetchImpl(uploadUrl, {
      method: 'PUT',
      headers: { 'content-type': mediaType },
      body: data,
      signal,
    })
    if (!put.ok) {
      const detail = await put.text().catch(() => '')
      throw new Error(`文件内容上传失败：HTTP ${put.status} ${detail.slice(0, 120)}`)
    }
    if (!fileId) fileId = String(part.fileId ?? '')
  }

  if (!fileId) throw new Error('上传接口没给 fileId')

  if (!rapid) {
    await postJson(`${ENDPOINTS.personal}/hcy/file/complete`, {
      authorization,
      version: 'v1',
      signal,
      fetchImpl,
      body: { fileId, uploadId, contentHash, contentHashAlgorithm: 'sha256', size },
    }).catch(() => {})
  }

  remember(key, { fileId, name: fileName })
  return { fileId, name: fileName, size, rapid }
}

/**
 * Build the `attachment` object for one turn, uploading each part in order.
 *
 * @param options the credential and the turn's content blocks.
 * @returns the attachment object, or `null` when the turn carries none.
 */
export async function collectAttachment({ authorization, content, signal, fetchImpl = fetch, readImage, fileHostPath }) {
  const fileList = []
  const kinds = new Set()
  const seen = new Set()
  const add = (fileId, name, isImage = false) => {
    if (!fileId || seen.has(fileId)) return
    seen.add(fileId)
    fileList.push({ fileId, name: name || fileId })
    kinds.add(isImage ? ATTACHMENT_KIND.image : ATTACHMENT_KIND.document)
  }

  for (const block of Array.isArray(content) ? content : []) {
    if (block?.type === 'image' && block.attachment && typeof readImage === 'function') {
      const image = await readImage(block.attachment, signal)
      const mediaType = image.mediaType || block.attachment.mediaType || 'image/png'
      const uploaded = await uploadToCloud({
        authorization,
        data: image.data,
        mediaType,
        signal,
        fetchImpl,
      })
      add(uploaded.fileId, uploaded.name, true)
      continue
    }
    if (block?.type === 'file' && block.attachment) {
      const hostPath = typeof fileHostPath === 'function' ? fileHostPath(block.attachment) : undefined
      const bytes = await readFileBytes(block.attachment, signal, hostPath)
      const uploaded = await uploadToCloud({
        authorization,
        data: bytes,
        name: uploadName(bytes, block.attachment.name || ''),
        signal,
        fetchImpl,
      })
      add(uploaded.fileId, uploaded.name, false)
    }
  }

  // 直接复用个人云盘中已存在的文件（无需下载再重复上传）。
  const cloudRefs = extractCloudFileRefs(content)
  for (const ref of cloudRefs) {
    let fileId = ref.fileId
    let name = ref.name
    if (!fileId && ref.path) {
      const node = await resolveCloudPath({ authorization, path: ref.path, signal, fetchImpl })
      if (node.type === 'folder') throw new Error(`云盘引用「${node.path}」是文件夹，无法直接作为对话附件`)
      fileId = node.fileId
      name = name || node.name
    }
    if (fileId) {
      const displayName = name || ref.path?.split('/').pop() || fileId
      add(fileId, displayName, IMAGE_EXT_PATTERN.test(displayName))
    }
  }

  if (!fileList.length) return null
  return { attachmentTypeList: [...kinds], fileList }
}

/** Read one file attachment's bytes through the attachment seam. */
export async function readFileBytes(attachment, _signal, hostPath = '') {
  // 新宿主只给 FileAttachmentRef（attachmentId/name/bytes），没有 path；host 路径
  // 必须由 attachments.fileHostPath() 解析。旧宿主仍保留 attachment.path 兜底。
  const path = hostPath || attachment?.path
  if (!path) throw new Error('文件附件没有可用路径')
  const { readFile } = await import('node:fs/promises')
  return readFile(path)
}
