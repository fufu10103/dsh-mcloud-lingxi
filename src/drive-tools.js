/**
 * 移动云盘 Agent 工具定义（注册到 `ctx.tools`）。
 *
 * 共 5 个工具，读写分离：
 * - `mcloud_drive_browse`（只读）：查容量、列目录、搜索文件、查回收站
 * - `mcloud_drive_read`（只读）：获取下载直链、读文本文件、下载到本地
 * - `mcloud_drive_upload`（写入）：上传本地文件到云盘（支持秒传与分片）
 * - `mcloud_drive_manage`（写入）：新建文件夹、重命名、移动、复制、移入回收站、从回收站还原
 * - `mcloud_drive_share`（查/写）：查看分享列表、创建分享外链、取消分享
 */

import { createHash } from 'node:crypto'
import { existsSync, realpathSync } from 'node:fs'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'

import {
  cancelShareLinks,
  copyDriveItems,
  createDriveFolder,
  createShareLink,
  downloadDriveFile,
  getDiskQuota,
  getDownloadUrl,
  listDrive,
  listRecycleBin,
  listShareLinks,
  moveDriveItems,
  normalizeCloudPath,
  readDriveTextFile,
  renameDriveItem,
  restoreRecycleBinItems,
  searchDrive,
  trashDriveItems,
  uploadDriveFile,
} from './drive.js'

const JSON_OUTPUT = {
  schema: {
    type: 'object',
    additionalProperties: true,
  },
  render: (_args, value) => [{
    type: 'text',
    text: JSON.stringify(value, null, 2),
  }],
}

function isInsideRoot(root, candidate) {
  const rel = relative(root, candidate)
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel))
}

function resolveRealAncestor(targetPath) {
  let current = targetPath
  while (!existsSync(current)) {
    const parent = dirname(current)
    if (parent === current) return current
    current = parent
  }
  try {
    return realpathSync(current)
  } catch {
    return current
  }
}

function resolveHostPath(inputPath, exec) {
  const raw = String(inputPath ?? '').trim()
  if (!raw) return ''
  const base = resolve(exec?.host?.cwd || process.cwd())
  const target = resolve(base, raw)
  if (!isInsideRoot(base, target)) {
    throw new Error(`本地路径超出当前工作区目录（${base}），已拒绝访问：${raw}`)
  }
  let baseReal = base
  try {
    baseReal = realpathSync(base)
  } catch { /* base may not exist yet */ }
  const ancestorReal = resolveRealAncestor(target)
  if (!isInsideRoot(baseReal, ancestorReal)) {
    throw new Error(`本地路径通过符号链接逃逸出工作区目录（${base}），已拒绝访问：${raw}`)
  }
  return target
}

/** 规范化云盘目录白名单（空数组或含 `/` 表示不限制）。 */
export function normalizeAllowedPaths(rawList) {
  if (!Array.isArray(rawList)) return []
  const out = []
  const seen = new Set()
  for (const raw of rawList) {
    const text = String(raw ?? '').trim()
    if (!text) continue
    const normalized = normalizeCloudPath(text)
    if (normalized === '/') return []
    if (!seen.has(normalized)) {
      seen.add(normalized)
      out.push(normalized)
    }
  }
  return out
}

/** 检查目标云盘路径是否落在允许的目录白名单内。 */
export function isCloudPathAllowed(candidatePath, allowedPaths) {
  const roots = normalizeAllowedPaths(allowedPaths)
  if (!roots.length) return true
  const normalized = normalizeCloudPath(candidatePath || '/')
  return roots.some((root) => normalized === root || normalized.startsWith(`${root}/`))
}

function assertEnabled(getPolicy) {
  const policy = getPolicy()
  if (!policy.enabled) {
    throw new Error('移动云盘工具已在「设置 → 移动云盘 → 云盘」中关闭')
  }
  return { ...policy, allowedPaths: normalizeAllowedPaths(policy.allowedPaths) }
}

function assertWritable(getPolicy) {
  const policy = assertEnabled(getPolicy)
  if (policy.readOnly) {
    throw new Error('移动云盘当前处于只读保护模式，禁止上传/修改/移入回收站；可在「设置 → 移动云盘 → 云盘」关闭只读保护')
  }
  return policy
}

function authScopeKey(authorization) {
  return createHash('sha256').update(String(authorization ?? '')).digest('hex').slice(0, 16)
}

const VERIFIED_ID_LIMIT = 2000

function rememberVerifiedPath(verifiedByAuth, authorization, fileId, cloudPath) {
  const id = String(fileId ?? '').trim()
  const rawPath = String(cloudPath ?? '').trim()
  if (!id || id === '/' || !rawPath || !rawPath.startsWith('/')) return
  let normalized
  try { normalized = normalizeCloudPath(rawPath) } catch { return }
  const key = authScopeKey(authorization)
  let bucket = verifiedByAuth.get(key)
  if (!bucket) {
    bucket = new Map()
    verifiedByAuth.set(key, bucket)
  }
  bucket.delete(id)
  bucket.set(id, normalized)
  while (bucket.size > VERIFIED_ID_LIMIT) {
    const oldest = bucket.keys().next().value
    if (oldest === undefined) break
    bucket.delete(oldest)
  }
}

function lookupVerifiedPath(verifiedByAuth, authorization, fileId) {
  const id = String(fileId ?? '').trim()
  if (!id) return ''
  return verifiedByAuth.get(authScopeKey(authorization))?.get(id) || ''
}

function assertAllowedCloudPath(candidatePath, allowedPaths, label = '云盘路径') {
  if (!allowedPaths.length) return
  const raw = String(candidatePath ?? '').trim()
  if (!raw) {
    throw new Error(`移动云盘已启用目录白名单（仅允许：${allowedPaths.join('、')}），请显式传入白名单内的${label}`)
  }
  const normalized = normalizeCloudPath(raw)
  if (!isCloudPathAllowed(normalized, allowedPaths)) {
    throw new Error(`${label} "${normalized}" 不在允许访问的云盘目录白名单内（仅允许：${allowedPaths.join('、')}）`)
  }
}

function assertAllowedFileId(verifiedByAuth, authorization, fileId, allowedPaths, label = 'fileId') {
  if (!allowedPaths.length) return ''
  const id = String(fileId ?? '').trim()
  if (!id) return ''
  if (id === '/') {
    throw new Error(`移动云盘已启用目录白名单（仅允许：${allowedPaths.join('、')}），禁止访问根目录 "/"`)
  }
  const knownPath = lookupVerifiedPath(verifiedByAuth, authorization, id)
  if (!knownPath || !isCloudPathAllowed(knownPath, allowedPaths)) {
    throw new Error(`目录白名单已开启（仅允许：${allowedPaths.join('、')}），未确认归属路径的 ${label} "${id}" 已拒绝访问；请改用白名单内的 path 参数，或先浏览白名单目录`)
  }
  return knownPath
}

/**
 * 构造 5 个移动云盘 Agent 工具。
 *
 * @param options.readAuthorization 读取当前账号的 `Basic …` 授权头。
 * @param options.getPolicy 返回 `{ enabled: boolean, readOnly: boolean }`。
 * @param options.fetchImpl 可选自定义 fetch（供离线测试注入）。
 */
export function createDriveTools({ readAuthorization, getPolicy, fetchImpl = fetch }) {
  /** 按账号记录经白名单校验确认过的 fileId -> 云盘绝对路径，供后续按 ID 操作复用。 */
  const verifiedByAuth = new Map()

  const recordItems = (authorization, basePath, items) => {
    if (!basePath || !basePath.startsWith('/')) return
    for (const item of Array.isArray(items) ? items : []) {
      if (!item?.fileId) continue
      const itemPath = item.path && item.path.startsWith('/')
        ? item.path
        : basePath === '/' ? `/${item.name}` : `${basePath}/${item.name}`
      rememberVerifiedPath(verifiedByAuth, authorization, item.fileId, itemPath)
    }
  }

  const browseTool = {
    name: 'mcloud_drive_browse',
    host: 'independent',
    description: 'Browse China Mobile Cloud Drive (移动云盘): inspect storage quota, list a directory by path or fileId, search files recursively by keyword, or list recycle bin items.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['quota', 'list', 'search', 'trash_list'],
          description: 'Operation: "quota" checks total/used/free storage, "list" lists directory contents, "search" finds files/folders by filename substring, "trash_list" lists recycle bin entries.',
        },
        path: {
          type: 'string',
          description: 'Cloud folder path starting with "/" (default "/"). For search by non-root fileId, also provide its absolute path for full result paths; otherwise paths are relative to that folder. Use fileId for follow-up actions.',
        },
        fileId: {
          type: 'string',
          description: 'Optional cloud folder fileId (overrides path for "list" and "search"). Root folder id is "/".',
        },
        query: {
          type: 'string',
          description: 'Case-insensitive filename keyword for action "search".',
        },
        pageCursor: {
          type: 'string',
          description: 'Pagination cursor returned by a previous "list" call.',
        },
        pageSize: {
          type: 'integer',
          description: 'Items per page for "list" (1-200, default 100).',
        },
        orderBy: {
          type: 'string',
          enum: ['updated_at', 'created_at', 'name', 'size'],
          description: 'Sort field for "list" (default "updated_at").',
        },
        orderDirection: {
          type: 'string',
          enum: ['ASC', 'DESC'],
          description: 'Sort direction for "list" (default "DESC").',
        },
        maxDepth: {
          type: 'integer',
          description: 'Maximum folder recursion depth for "search" (0-8, default 4; 0 searches only this directory). If truncated is true, the results are partial; narrow the search folder.',
        },
        maxResults: {
          type: 'integer',
          description: 'Maximum matches to return for "search" (1-200, default 50).',
        },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: JSON_OUTPUT,
    isConcurrencySafe: () => true,
    presentCall: (args) => {
      const action = args?.action
      if (action === 'quota') return { card: 'generic', title: '查询移动云盘空间配额', kind: 'read', rawInput: args }
      if (action === 'search') return { card: 'generic', title: `搜索移动云盘：${args?.query || ''}`, kind: 'search', rawInput: args }
      if (action === 'trash_list') return { card: 'generic', title: '查看移动云盘回收站', kind: 'read', rawInput: args }
      return { card: 'generic', title: `浏览移动云盘：${args?.path || args?.fileId || '/'}`, kind: 'read', rawInput: args }
    },
    async execute(args, exec) {
      const policy = assertEnabled(getPolicy)
      const allowedPaths = policy.allowedPaths
      const authorization = await readAuthorization()
      const signal = exec?.signal
      if (args.action === 'quota') {
        const quota = await getDiskQuota({ authorization, signal, fetchImpl })
        return allowedPaths.length ? { ...quota, allowedPaths } : quota
      }
      if (args.action === 'list') {
        let knownPath = ''
        if (allowedPaths.length) {
          if (args.fileId) {
            knownPath = assertAllowedFileId(verifiedByAuth, authorization, args.fileId, allowedPaths, 'fileId')
            if (args.path) assertAllowedCloudPath(args.path, allowedPaths, '目录路径')
          } else {
            assertAllowedCloudPath(args.path, allowedPaths, '目录路径')
          }
        }
        const listed = await listDrive({
          authorization,
          path: args.path,
          fileId: args.fileId,
          pageCursor: args.pageCursor,
          pageSize: args.pageSize,
          orderBy: args.orderBy,
          orderDirection: args.orderDirection,
          signal,
          fetchImpl,
        })
        const resolvedBase = listed.folder?.path || knownPath || (args.path ? normalizeCloudPath(args.path) : '')
        if (resolvedBase) {
          rememberVerifiedPath(verifiedByAuth, authorization, listed.folder?.fileId, resolvedBase)
          recordItems(authorization, resolvedBase, listed.items)
        }
        return listed
      }
      if (args.action === 'search') {
        let searchPath = args.path
        if (allowedPaths.length) {
          if (args.fileId) {
            const knownPath = assertAllowedFileId(verifiedByAuth, authorization, args.fileId, allowedPaths, 'fileId')
            searchPath = knownPath
          } else {
            assertAllowedCloudPath(args.path, allowedPaths, '搜索起始目录')
          }
        }
        const res = await searchDrive({
          authorization,
          query: args.query,
          path: searchPath,
          fileId: args.fileId,
          maxDepth: args.maxDepth,
          maxResults: args.maxResults,
          signal,
          fetchImpl,
        })
        for (const match of res.matches || []) {
          if (match?.fileId && match?.path && match.path.startsWith('/')) {
            rememberVerifiedPath(verifiedByAuth, authorization, match.fileId, match.path)
          }
        }
        return res
      }
      if (args.action === 'trash_list') {
        if (allowedPaths.length) {
          throw new Error(`移动云盘已启用目录白名单（仅允许：${allowedPaths.join('、')}），回收站覆盖全盘，暂不允许 Agent 访问`)
        }
        return listRecycleBin({
          authorization,
          pageCursor: args.pageCursor,
          pageSize: args.pageSize,
          signal,
          fetchImpl,
        })
      }
      throw new Error(`不支持的 browse action：${args.action}`)
    },
  }

  const readTool = {
    name: 'mcloud_drive_read',
    host: 'independent',
    description: 'Read or download a file from China Mobile Cloud Drive (移动云盘): get a temporary direct download URL, read UTF-8 text content directly, or download to a local file path.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['link', 'read_text', 'download'],
          description: '"link" returns a temporary download URL; "read_text" fetches UTF-8 text up to maxBytes; "download" saves the file to destPath.',
        },
        path: {
          type: 'string',
          description: 'Cloud file path starting with "/" (used when fileId is omitted).',
        },
        fileId: {
          type: 'string',
          description: 'Cloud fileId (overrides path).',
        },
        destPath: {
          type: 'string',
          description: 'Local destination file path inside the current workspace (required for action "download"). Paths outside the workspace are rejected.',
        },
        overwrite: {
          type: 'boolean',
          description: 'For action "download": whether to overwrite an existing local file (default false).',
        },
        maxBytes: {
          type: 'integer',
          description: 'Byte cap: default 65536 (max 524288) for "read_text", default and max 209715200 (200 MB) for "download".',
        },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: JSON_OUTPUT,
    isConcurrencySafe: () => true,
    presentCall: (args) => {
      const target = args?.path || args?.fileId || ''
      if (args?.action === 'download') return { card: 'generic', title: `下载云盘文件：${target}`, kind: 'fetch', rawInput: args }
      if (args?.action === 'link') return { card: 'generic', title: `获取云盘直链：${target}`, kind: 'fetch', rawInput: args }
      return { card: 'generic', title: `读取云盘文本：${target}`, kind: 'read', rawInput: args }
    },
    async execute(args, exec) {
      const policy = assertEnabled(getPolicy)
      const allowedPaths = policy.allowedPaths
      const authorization = await readAuthorization()
      if (allowedPaths.length) {
        if (args.fileId) assertAllowedFileId(verifiedByAuth, authorization, args.fileId, allowedPaths, 'fileId')
        else assertAllowedCloudPath(args.path, allowedPaths, '文件路径')
      }
      const signal = exec?.signal
      if (args.action === 'link') {
        return getDownloadUrl({ authorization, fileId: args.fileId, path: args.path, signal, fetchImpl })
      }
      if (args.action === 'read_text') {
        return readDriveTextFile({
          authorization,
          fileId: args.fileId,
          path: args.path,
          maxBytes: args.maxBytes,
          signal,
          fetchImpl,
        })
      }
      if (args.action === 'download') {
        const destPath = resolveHostPath(args.destPath, exec)
        return downloadDriveFile({
          authorization,
          fileId: args.fileId,
          path: args.path,
          destPath,
          maxBytes: args.maxBytes,
          overwrite: args.overwrite === true,
          signal,
          fetchImpl,
        })
      }
      throw new Error(`不支持的 read action：${args.action}`)
    },
  }

  const uploadTool = {
    name: 'mcloud_drive_upload',
    host: 'independent',
    description: 'Upload a local file to China Mobile Cloud Drive (移动云盘), using SHA-256 rapid upload when available and chunked upload otherwise. Blocked when read-only protection is enabled.',
    parameters: {
      type: 'object',
      properties: {
        localPath: {
          type: 'string',
          description: 'Local file path inside the current workspace to upload. Paths outside the workspace are rejected.',
        },
        remoteDir: {
          type: 'string',
          description: 'Destination cloud folder path starting with "/" (default "/"). Ignored if parentFileId is provided.',
        },
        parentFileId: {
          type: 'string',
          description: 'Optional destination cloud folder fileId (overrides remoteDir).',
        },
        remoteName: {
          type: 'string',
          description: 'Optional target filename in the cloud drive (defaults to the local file basename).',
        },
        renameMode: {
          type: 'string',
          enum: ['auto_rename', 'force_rename', 'refuse'],
          description: 'Conflict handling when the target name exists (default "auto_rename").',
        },
      },
      required: ['localPath'],
      additionalProperties: false,
    },
    output: JSON_OUTPUT,
    isConcurrencySafe: () => false,
    presentCall: (args) => ({
      card: 'generic',
      title: `上传到移动云盘：${args?.localPath || ''} -> ${args?.remoteDir || args?.parentFileId || '/'}`,
      kind: 'edit',
      rawInput: args,
    }),
    async execute(args, exec) {
      const policy = assertWritable(getPolicy)
      const allowedPaths = policy.allowedPaths
      const authorization = await readAuthorization()
      let knownParent = ''
      if (allowedPaths.length) {
        if (args.parentFileId) {
          knownParent = assertAllowedFileId(verifiedByAuth, authorization, args.parentFileId, allowedPaths, 'parentFileId')
        } else {
          assertAllowedCloudPath(args.remoteDir, allowedPaths, '上传目录')
        }
      }
      const localPath = resolveHostPath(args.localPath, exec)
      const uploaded = await uploadDriveFile({
        authorization,
        localPath,
        remoteDir: args.remoteDir,
        parentFileId: args.parentFileId,
        remoteName: args.remoteName,
        renameMode: args.renameMode,
        signal: exec?.signal,
        fetchImpl,
      })
      const base = uploaded.path || (knownParent && uploaded.name ? `${knownParent}/${uploaded.name}` : '')
      if (uploaded.fileId && base) rememberVerifiedPath(verifiedByAuth, authorization, uploaded.fileId, base)
      return uploaded
    },
  }

  const manageTool = {
    name: 'mcloud_drive_manage',
    host: 'independent',
    description: 'Organize files and folders in China Mobile Cloud Drive (移动云盘): create a folder, rename, move, copy, move items to the recycle bin (trash; never permanently deletes), or restore items from the recycle bin. Blocked when read-only protection is enabled.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['mkdir', 'rename', 'move', 'copy', 'trash', 'restore'],
          description: 'Operation to perform: mkdir, rename, move, copy, trash (moves to recycle bin), or restore (restores recycle bin items by fileIds to their original location).',
        },
        name: {
          type: 'string',
          description: 'New folder name (for "mkdir") or new name (for "rename").',
        },
        parentPath: {
          type: 'string',
          description: 'Parent cloud folder path for "mkdir" (default "/").',
        },
        parentFileId: {
          type: 'string',
          description: 'Optional parent cloud folder fileId for "mkdir" (overrides parentPath).',
        },
        renameMode: {
          type: 'string',
          enum: ['auto_rename', 'force_rename', 'refuse'],
          description: 'Conflict policy for "mkdir" (default "auto_rename").',
        },
        fileId: {
          type: 'string',
          description: 'Single target fileId (for "rename", or shorthand for move/copy/trash).',
        },
        path: {
          type: 'string',
          description: 'Single target cloud path (for "rename", or shorthand for move/copy/trash).',
        },
        fileIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Target fileIds (for "move", "copy", "trash").',
        },
        paths: {
          type: 'array',
          items: { type: 'string' },
          description: 'Target cloud paths (for "move", "copy", "trash").',
        },
        toParentPath: {
          type: 'string',
          description: 'Destination cloud folder path (for "move", "copy").',
        },
        toParentFileId: {
          type: 'string',
          description: 'Destination cloud folder fileId (for "move", "copy"; overrides toParentPath).',
        },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: JSON_OUTPUT,
    isConcurrencySafe: () => false,
    presentCall: (args) => {
      const action = args?.action
      const kind = action === 'trash' ? 'delete' : action === 'move' ? 'move' : 'edit'
      return { card: 'generic', title: `整理移动云盘 (${action || ''})`, kind, rawInput: args }
    },
    async execute(args, exec) {
      const policy = assertWritable(getPolicy)
      const allowedPaths = policy.allowedPaths
      const authorization = await readAuthorization()
      const signal = exec?.signal
      if (args.action === 'mkdir') {
        let knownParent = ''
        if (allowedPaths.length) {
          if (args.parentFileId) {
            knownParent = assertAllowedFileId(verifiedByAuth, authorization, args.parentFileId, allowedPaths, 'parentFileId')
          } else {
            assertAllowedCloudPath(args.parentPath, allowedPaths, '父目录')
          }
        }
        const created = await createDriveFolder({
          authorization,
          name: args.name,
          parentPath: args.parentPath,
          parentFileId: args.parentFileId,
          renameMode: args.renameMode,
          signal,
          fetchImpl,
        })
        const base = created.path || (knownParent && created.name ? `${knownParent}/${created.name}` : '')
        if (created.fileId && base) rememberVerifiedPath(verifiedByAuth, authorization, created.fileId, base)
        return created
      }
      if (args.action === 'rename') {
        if (allowedPaths.length) {
          if (args.fileId) assertAllowedFileId(verifiedByAuth, authorization, args.fileId, allowedPaths, 'fileId')
          else assertAllowedCloudPath(args.path, allowedPaths, '目标路径')
        }
        return renameDriveItem({
          authorization,
          fileId: args.fileId,
          path: args.path,
          newName: args.name,
          signal,
          fetchImpl,
        })
      }
      const fileIds = Array.isArray(args.fileIds) ? [...args.fileIds] : []
      if (args.fileId) fileIds.push(args.fileId)
      const paths = Array.isArray(args.paths) ? [...args.paths] : []
      if (args.path) paths.push(args.path)
      if (args.action === 'move') {
        if (allowedPaths.length) {
          for (const id of fileIds) assertAllowedFileId(verifiedByAuth, authorization, id, allowedPaths, 'fileId')
          for (const p of paths) assertAllowedCloudPath(p, allowedPaths, '源路径')
          if (args.toParentFileId) assertAllowedFileId(verifiedByAuth, authorization, args.toParentFileId, allowedPaths, 'toParentFileId')
          else assertAllowedCloudPath(args.toParentPath, allowedPaths, '目标目录')
        }
        return moveDriveItems({
          authorization,
          fileIds,
          paths,
          toParentFileId: args.toParentFileId,
          toParentPath: args.toParentPath,
          signal,
          fetchImpl,
        })
      }
      if (args.action === 'copy') {
        if (allowedPaths.length) {
          for (const id of fileIds) assertAllowedFileId(verifiedByAuth, authorization, id, allowedPaths, 'fileId')
          for (const p of paths) assertAllowedCloudPath(p, allowedPaths, '源路径')
          if (args.toParentFileId) assertAllowedFileId(verifiedByAuth, authorization, args.toParentFileId, allowedPaths, 'toParentFileId')
          else assertAllowedCloudPath(args.toParentPath, allowedPaths, '目标目录')
        }
        return copyDriveItems({
          authorization,
          fileIds,
          paths,
          toParentFileId: args.toParentFileId,
          toParentPath: args.toParentPath,
          signal,
          fetchImpl,
        })
      }
      if (args.action === 'trash') {
        if (allowedPaths.length) {
          for (const id of fileIds) assertAllowedFileId(verifiedByAuth, authorization, id, allowedPaths, 'fileId')
          for (const p of paths) assertAllowedCloudPath(p, allowedPaths, '目标路径')
        }
        return trashDriveItems({ authorization, fileIds, paths, signal, fetchImpl })
      }
      if (args.action === 'restore') {
        if (allowedPaths.length) {
          throw new Error(`移动云盘已启用目录白名单（仅允许：${allowedPaths.join('、')}），回收站还原可能恢复到白名单之外的原目录，暂不允许 Agent 执行`)
        }
        return restoreRecycleBinItems({ authorization, fileIds, signal, fetchImpl })
      }
      throw new Error(`不支持的 manage action：${args.action}`)
    },
  }

  const shareTool = {
    name: 'mcloud_drive_share',
    host: 'independent',
    description: 'Manage China Mobile Cloud Drive (移动云盘) share outlinks: list sent or received shares, create a new share link (with optional server-generated extract code and expiry), or cancel existing share links. Creating and cancelling are blocked when read-only protection is enabled.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['list', 'create', 'cancel'],
          description: 'Operation: "list" lists shares, "create" creates a share link, "cancel" revokes share links.',
        },
        kind: {
          type: 'string',
          enum: ['sent', 'received'],
          description: 'For "list": "sent" (shares I created, default) or "received" (shares sent to me).',
        },
        start: {
          type: 'integer',
          description: 'For "list": 1-based inclusive start index (default 1).',
        },
        end: {
          type: 'integer',
          description: 'For "list": 1-based inclusive end index (default 100).',
        },
        path: {
          type: 'string',
          description: 'Single cloud path to share (for "create").',
        },
        paths: {
          type: 'array',
          items: { type: 'string' },
          description: 'Cloud paths to share (for "create", up to 50 total items).',
        },
        fileId: {
          type: 'string',
          description: 'Single file ID to share (for "create"). For folders, use folderId/folderIds or path/paths.',
        },
        fileIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'File IDs to share (for "create").',
        },
        folderId: {
          type: 'string',
          description: 'Single folder ID to share (for "create").',
        },
        folderIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Folder IDs to share (for "create").',
        },
        name: {
          type: 'string',
          description: 'Optional display title for the created share link.',
        },
        // Do NOT name this field `encrypted`: some OpenAI-compatible relays
        // (including the custom GPT route) reject the whole request with
        // `response.failed / upstream_error` when a tool schema declares a
        // property with that name. createShareLink() still receives it as `encrypted`.
        withExtractCode: {
          type: 'boolean',
          description: 'For "create": request a 4-char extract code (returned as passwd) by default. Set false only when a link without an extract code is requested.',
        },
        expiresDays: {
          type: 'integer',
          enum: [0, 1, 7],
          description: 'For "create": validity in days — 7 (default), 1, or 0 (permanent only if explicitly requested).',
        },
        linkId: {
          type: 'string',
          description: 'Single share linkId or share URL to cancel (for "cancel").',
        },
        linkIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Share linkIds or share URLs to cancel (for "cancel", up to 50).',
        },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: JSON_OUTPUT,
    isConcurrencySafe: (args) => args?.action === 'list',
    presentCall: (args) => {
      const action = args?.action
      if (action === 'list') return { card: 'generic', title: `查看移动云盘分享列表（${args?.kind === 'received' ? '收到的' : '发出的'}）`, kind: 'read', rawInput: args }
      if (action === 'cancel') return { card: 'generic', title: '取消移动云盘分享链接', kind: 'delete', rawInput: args }
      return { card: 'generic', title: `创建移动云盘分享链接：${args?.name || args?.path || ''}`, kind: 'edit', rawInput: args }
    },
    async execute(args, exec) {
      if (args.action === 'list') {
        assertEnabled(getPolicy)
        const authorization = await readAuthorization()
        return listShareLinks({
          authorization,
          kind: args.kind || 'sent',
          start: args.start,
          end: args.end,
          signal: exec?.signal,
          fetchImpl,
        })
      }
      const policy = assertWritable(getPolicy)
      const allowedPaths = policy.allowedPaths
      const authorization = await readAuthorization()
      const signal = exec?.signal
      if (args.action === 'create') {
        const paths = Array.isArray(args.paths) ? [...args.paths] : []
        if (args.path) paths.push(args.path)
        const fileIds = Array.isArray(args.fileIds) ? [...args.fileIds] : []
        if (args.fileId) fileIds.push(args.fileId)
        const folderIds = Array.isArray(args.folderIds) ? [...args.folderIds] : []
        if (args.folderId) folderIds.push(args.folderId)
        if (allowedPaths.length) {
          for (const p of paths) assertAllowedCloudPath(p, allowedPaths, '分享路径')
          for (const id of fileIds) assertAllowedFileId(verifiedByAuth, authorization, id, allowedPaths, 'fileId')
          for (const id of folderIds) assertAllowedFileId(verifiedByAuth, authorization, id, allowedPaths, 'folderId')
        }
        return createShareLink({
          authorization,
          paths,
          fileIds,
          folderIds,
          name: args.name,
          // `encrypted` was the old tool argument name; keep accepting it for direct callers.
          encrypted: (args.withExtractCode ?? args.encrypted) !== false,
          expiresDays: args.expiresDays ?? 7,
          signal,
          fetchImpl,
        })
      }
      if (args.action === 'cancel') {
        const linkIds = Array.isArray(args.linkIds) ? [...args.linkIds] : []
        if (args.linkId) linkIds.push(args.linkId)
        return cancelShareLinks({ authorization, linkIds, signal, fetchImpl })
      }
      throw new Error(`不支持的 share action：${args.action}`)
    },
  }

  return [browseTool, readTool, uploadTool, manageTool, shareTool]
}
