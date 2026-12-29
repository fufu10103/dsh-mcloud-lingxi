/**
 * Offline end-to-end tests for China Mobile Cloud Drive client & Agent tools.
 *
 * Runs against a local HTTP server mimicking `/user/getUser`,
 * `/user/disk/quota/detail`, and `/hcy/file/*` + `/hcy/recyclebin/batchTrash`,
 * so zero network or real account is needed.
 */

import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { forgetAccount } from '../src/account.js'
import { ENDPOINTS } from '../src/wire.js'
import {
  calculateMcloudSign,
  cancelShareLinks,
  copyDriveItems,
  createDriveFolder,
  createShareLink,
  downloadDriveFile,
  formatBytes,
  getDiskQuota,
  getDownloadUrl,
  listDrive,
  listRecycleBin,
  listShareLinks,
  moveDriveItems,
  normalizeCloudPath,
  normalizeShareLinkId,
  readDriveTextFile,
  renameDriveItem,
  restoreRecycleBinItems,
  searchDrive,
  trashDriveItems,
  uploadDriveBuffer,
  uploadDriveFile,
} from '../src/drive.js'
import { createDriveTools } from '../src/drive-tools.js'

const SUPPORTED_SCHEMA_KEYS = new Set([
  'type', 'oneOf', 'properties', 'required', 'additionalProperties',
  'items', 'enum', 'const', 'description', 'title', 'default', 'examples',
])

function assertDshSchema(node, path = 'root') {
  assert.equal(typeof node, 'object', `${path} must be an object`)
  for (const key of Object.keys(node)) {
    assert.ok(SUPPORTED_SCHEMA_KEYS.has(key), `unsupported JSON schema keyword ${path}.${key}`)
  }
  if (node.properties) {
    for (const [k, v] of Object.entries(node.properties)) assertDshSchema(v, `${path}.properties.${k}`)
  }
  if (node.items) assertDshSchema(node.items, `${path}.items`)
  if (Array.isArray(node.oneOf)) {
    node.oneOf.forEach((child, i) => assertDshSchema(child, `${path}.oneOf[${i}]`))
  }
}

function startFakeDriveServer() {
  const calls = []
  let uploadedBody = Buffer.alloc(0)
  let serverUrl = ''

  const tree = {
    '/': [
      { fileId: 'dir-docs', name: '文档', type: 'folder', size: 0, createdAt: '2026-12-01', updatedAt: '2026-12-20' },
      { fileId: 'file-hello', name: 'hello.txt', type: 'file', size: 12, createdAt: '2026-12-02', updatedAt: '2026-12-21' },
      { fileId: 'file-bin', name: 'archive.bin', type: 'file', size: 8, createdAt: '2026-12-02', updatedAt: '2026-12-21' },
    ],
    'dir-docs': [
      { fileId: 'file-report', name: '2026-Report.md', type: 'file', size: 24, createdAt: '2026-12-10', updatedAt: '2026-12-22' },
    ],
  }

  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const raw = Buffer.concat(chunks)
    const url = req.url || '/'

    if (req.method === 'GET' && url.startsWith('/dl/')) {
      if (url === '/dl/hello') {
        res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' })
        res.end('Hello MCloud')
        return
      }
      if (url === '/dl/bin') {
        res.writeHead(200, { 'content-type': 'application/octet-stream' })
        res.end(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01, 0x02, 0x03]))
        return
      }
    }

    if (req.method === 'PUT' && url === '/upload/part1') {
      uploadedBody = raw
      res.writeHead(200)
      res.end('ok')
      return
    }

    let body = {}
    try { body = JSON.parse(raw.toString('utf8') || '{}') } catch { body = {} }
    calls.push({ method: req.method, url, headers: req.headers, body })

    const json = (payload, status = 200) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(payload))
    }

    if (url === '/user/getUser') {
      return json({ success: true, data: { userDomainId: 'uid-42' } })
    }
    if (url === '/user/disk/quota/detail') {
      return json({ success: true, data: { diskSize: 10240, freeDiskSize: 4096 } })
    }
    if (url === '/hcy/file/list') {
      const items = tree[body.parentFileId] || []
      return json({ success: true, data: { items, nextPageCursor: '' } })
    }
    if (url === '/hcy/file/getDownloadUrl') {
      if (body.fileId === 'file-hello') {
        return json({ success: true, data: { cdnSwitch: true, cdnUrl: `${serverUrl}/dl/hello`, url: `${serverUrl}/dl/fallback` } })
      }
      if (body.fileId === 'file-bin') {
        return json({ success: true, data: { cdnSwitch: false, url: `${serverUrl}/dl/bin` } })
      }
      if (body.fileId === 'file-xss') {
        return json({ success: true, data: { cdnSwitch: false, url: 'javascript:alert(1)' } })
      }
      return json({ success: false, message: 'not found' }, 404)
    }
    if (url === '/hcy/file/create') {
      if (body.type === 'folder') {
        return json({ success: true, data: { fileId: 'dir-new', fileName: body.name } })
      }
      if (body.name === 'rapid.txt') {
        return json({ success: true, data: { fileId: 'file-rapid', fileName: 'rapid.txt', rapidUpload: true } })
      }
      return json({
        success: true,
        data: {
          fileId: 'file-uploaded',
          uploadId: 'up-1',
          fileName: body.name,
          partInfos: [{ partNumber: 1, uploadUrl: `${serverUrl}/upload/part1` }],
        },
      })
    }
    if (url === '/hcy/file/complete') {
      return json({ success: true, data: { fileId: body.fileId } })
    }
    if (url === '/hcy/file/update') {
      return json({ success: true, data: { fileId: body.fileId, name: body.name } })
    }
    if (
      url === '/hcy/file/batchMove'
      || url === '/hcy/file/batchCopy'
      || url === '/hcy/recyclebin/batchTrash'
      || url === '/hcy/recyclebin/batchRestore'
    ) {
      return json({ success: true, data: {} })
    }
    if (url === '/hcy/recyclebin/list') {
      return json({
        success: true,
        data: {
          items: [
            {
              fileId: 'trash-1',
              name: 'old-note.md',
              type: 'file',
              size: 128,
              trashedAt: '2026-12-26T10:00:00Z',
              remainingTime: 9,
            },
          ],
          nextPageCursor: '',
        },
      })
    }
    if (url === '/orchestration/personalCloud-rebuild/outlink/v1.0/getOutLink') {
      const reqObj = body.getOutLinkReq || {}
      return json({
        success: true,
        data: {
          result: { resultCode: '0', resultDesc: 'success' },
          getOutLinkRes: {
            getOutLinkResSet: [
              {
                linkID: 'LinkAbc123456',
                linkUrl: 'https://caiyun.139.com/w/i/LinkAbc123456',
                objID: reqObj.coIDLst?.[0] || reqObj.caIDLst?.[0] || '',
                passwd: reqObj.encrypt ? '9x7k' : '',
              },
            ],
          },
        },
      })
    }
    if (url === '/orchestration/personalCloud-rebuild/outlink/v1.0/getOutLinkList') {
      const reqObj = body.getOutLinkLstReq || {}
      return json({
        success: true,
        data: {
          result: { resultCode: '0', resultDesc: 'success' },
          getOutLinkLstRes: {
            count: '1',
            outLinks: [
              {
                linkID: reqObj.qryType === 2 ? 'RecvLink999' : 'LinkAbc123456',
                lkName: reqObj.qryType === 2 ? '收到的资料' : 'hello.txt',
                url: `https://caiyun.139.com/w/i/${reqObj.qryType === 2 ? 'RecvLink999' : 'LinkAbc123456'}`,
                passwd: '9x7k',
                encrypt: '1',
                pubType: '1',
                objType: '2',
                dlTimes: '3',
                svTimes: '1',
                brwTimes: '12',
                isOutLinkInvalid: 0,
                ctTime: '2026-12-27 12:00:00',
                expireTime: '2027-01-03 12:00:00',
              },
            ],
          },
        },
      })
    }
    if (url === '/orchestration/personalCloud-rebuild/outlink/v1.0/delOutLink') {
      return json({
        success: true,
        data: {
          result: { resultCode: '0', resultDesc: 'success' },
        },
      })
    }
    return json({ success: false, message: `unexpected ${url}` }, 404)
  })

  return new Promise((resolvePromise) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      serverUrl = `http://127.0.0.1:${address.port}`
      resolvePromise({
        url: serverUrl,
        calls,
        getUploaded: () => uploadedBody,
        close: () => new Promise((done) => server.close(done)),
      })
    })
  })
}

test('calculateMcloudSign produces stable 32-char uppercase MD5 hex', () => {
  const s1 = calculateMcloudSign('{"parentFileId":"/"}', '2026-12-27 23:30:00', 'abcdef1234567890')
  const s2 = calculateMcloudSign('{"parentFileId":"/"}', '2026-12-27 23:30:00', 'abcdef1234567890')
  assert.equal(s1, s2)
  assert.match(s1, /^[0-9A-F]{32}$/)
})

test('normalizeCloudPath cleans slashes and rejects traversal', () => {
  assert.equal(normalizeCloudPath(''), '/')
  assert.equal(normalizeCloudPath('文档/子目录/'), '/文档/子目录')
  assert.equal(formatBytes(1536), '1.50 KB')
  assert.equal(normalizeShareLinkId('https://caiyun.139.com/w/i/LinkAbc123456?from=web'), 'LinkAbc123456')
  assert.equal(normalizeShareLinkId('LinkAbc123456'), 'LinkAbc123456')
  assert.throws(() => normalizeCloudPath('/文档/../秘密'), /不能包含/)
})

test('drive client covers quota, list, search, read, download, upload, recycle bin, shares, and manage', async () => {
  const srv = await startFakeDriveServer()
  const prevPersonal = process.env.MCLOUD_PERSONAL_BASE
  const prevUser = process.env.MCLOUD_USER_BASE
  const prevOrch = process.env.MCLOUD_ORCH_BASE
  process.env.MCLOUD_PERSONAL_BASE = srv.url
  process.env.MCLOUD_USER_BASE = srv.url
  process.env.MCLOUD_ORCH_BASE = srv.url
  const auth = `Basic ${Buffer.from('mobile:13800138000:token1234567890', 'utf8').toString('base64')}`
  forgetAccount(auth)

  const workDir = await mkdtemp(join(tmpdir(), 'mcloud-drive-test-'))
  try {
    const quota = await getDiskQuota({ authorization: auth })
    assert.equal(quota.totalText, '10.0 GB')
    assert.equal(quota.freeText, '4.00 GB')
    assert.equal(quota.usedText, '6.00 GB')
    assert.equal(quota.usedPercent, 60)

    const root = await listDrive({ authorization: auth, path: '/' })
    assert.equal(root.items.length, 3)
    assert.equal(root.items[0].path, '/文档')

    const sub = await listDrive({ authorization: auth, path: '/文档' })
    assert.equal(sub.folder.fileId, 'dir-docs')
    assert.equal(sub.items[0].path, '/文档/2026-Report.md')

    const found = await searchDrive({ authorization: auth, query: 'report' })
    assert.equal(found.matches.length, 1)
    assert.equal(found.matches[0].fileId, 'file-report')

    const link = await getDownloadUrl({ authorization: auth, path: '/hello.txt' })
    assert.equal(link.url, `${srv.url}/dl/hello`)

    const text = await readDriveTextFile({ authorization: auth, path: '/hello.txt' })
    assert.equal(text.text, 'Hello MCloud')
    assert.equal(text.truncated, false)

    await assert.rejects(() => readDriveTextFile({ authorization: auth, path: '/archive.bin' }), /二进制/)

    const dest = join(workDir, 'saved', 'hello.txt')
    const downloaded = await downloadDriveFile({ authorization: auth, path: '/hello.txt', destPath: dest })
    assert.equal(downloaded.savedPath, dest)
    assert.equal(await readFile(dest, 'utf8'), 'Hello MCloud')

    // Default download refuses to overwrite an existing file; overwrite: true allows it.
    await assert.rejects(
      () => downloadDriveFile({ authorization: auth, path: '/hello.txt', destPath: dest }),
      /已存在/,
    )
    const overwritten = await downloadDriveFile({ authorization: auth, path: '/hello.txt', destPath: dest, overwrite: true })
    assert.equal(overwritten.savedPath, dest)

    // Unsafe URL schemes from upstream must be rejected.
    await assert.rejects(
      () => getDownloadUrl({ authorization: auth, fileId: 'file-xss' }),
      /不安全/,
    )

    const localNormal = join(workDir, 'upload.txt')
    await writeFile(localNormal, 'payload-123', 'utf8')
    const upNormal = await uploadDriveFile({ authorization: auth, localPath: localNormal, remoteDir: '/文档' })
    assert.equal(upNormal.fileId, 'file-uploaded')
    assert.equal(upNormal.rapid, false)
    assert.equal(srv.getUploaded().toString('utf8'), 'payload-123')

    const localRapid = join(workDir, 'rapid.txt')
    await writeFile(localRapid, 'dedup', 'utf8')
    const upRapid = await uploadDriveFile({ authorization: auth, localPath: localRapid, remoteDir: '/' })
    assert.equal(upRapid.fileId, 'file-rapid')
    assert.equal(upRapid.rapid, true)

    const folder = await createDriveFolder({ authorization: auth, name: '新目录', parentPath: '/文档' })
    assert.equal(folder.fileId, 'dir-new')
    assert.equal(folder.path, '/文档/新目录')

    const renamed = await renameDriveItem({ authorization: auth, path: '/hello.txt', newName: 'hi.txt' })
    assert.equal(renamed.fileId, 'file-hello')
    assert.equal(renamed.name, 'hi.txt')

    const moved = await moveDriveItems({ authorization: auth, paths: ['/hello.txt'], toParentPath: '/文档' })
    assert.deepEqual(moved.fileIds, ['file-hello'])
    assert.equal(moved.toParentFileId, 'dir-docs')

    const copied = await copyDriveItems({ authorization: auth, fileIds: ['file-hello'], toParentFileId: 'dir-docs' })
    assert.deepEqual(copied.fileIds, ['file-hello'])

    const trashed = await trashDriveItems({ authorization: auth, paths: ['/hello.txt'] })
    assert.deepEqual(trashed.trashedIds, ['file-hello'])

    const upBuf = await uploadDriveBuffer({ authorization: auth, data: Buffer.from('buf-data', 'utf8'), fileName: 'from-panel.txt', remoteDir: '/' })
    assert.equal(upBuf.fileId, 'file-uploaded')
    assert.equal(srv.getUploaded().toString('utf8'), 'buf-data')

    const trashPage = await listRecycleBin({ authorization: auth })
    assert.equal(trashPage.items.length, 1)
    assert.equal(trashPage.items[0].fileId, 'trash-1')
    assert.equal(trashPage.items[0].remainingDays, 9)

    const restored = await restoreRecycleBinItems({ authorization: auth, fileIds: ['trash-1'] })
    assert.deepEqual(restored.restoredIds, ['trash-1'])

    const defaults = await createShareLink({ authorization: auth, paths: ['/hello.txt'] })
    assert.equal(defaults.expiresDays, 7)
    assert.equal(defaults.passwd, '9x7k')
    const defaultRequest = srv.calls.findLast((c) => c.url.endsWith('/getOutLink')).body.getOutLinkReq
    assert.equal(defaultRequest.period, 7)
    assert.equal(defaultRequest.encrypt, 1)
    const shared = await createShareLink({ authorization: auth, paths: ['/hello.txt', '/文档'], encrypted: true, expiresDays: 7 })
    assert.equal(shared.linkId, 'LinkAbc123456')
    assert.equal(shared.passwd, '9x7k')
    const shareReqCall = srv.calls.findLast((c) => c.url.endsWith('/getOutLink'))
    assert.deepEqual(shareReqCall.body.getOutLinkReq.coIDLst, ['file-hello'])
    assert.deepEqual(shareReqCall.body.getOutLinkReq.caIDLst, ['dir-docs'])
    assert.equal(shareReqCall.body.getOutLinkReq.commonAccountInfo.account, '13800138000')
    assert.equal(shareReqCall.headers['hcy-cool-flag'], undefined)

    const sentShares = await listShareLinks({ authorization: auth, kind: 'sent' })
    assert.equal(sentShares.count, 1)
    assert.equal(sentShares.items[0].linkId, 'LinkAbc123456')
    assert.equal(sentShares.items[0].downloads, 3)
    assert.equal(sentShares.items[0].browsing, 12)

    const recvShares = await listShareLinks({ authorization: auth, kind: 'received' })
    assert.equal(recvShares.items[0].linkId, 'RecvLink999')

    const cancelled = await cancelShareLinks({ authorization: auth, linkIds: ['https://caiyun.139.com/w/i/LinkAbc123456'] })
    assert.deepEqual(cancelled.cancelledIds, ['LinkAbc123456'])

    // Every drive API call must carry mcloud-sign.
    const listCall = srv.calls.find((c) => c.url === '/hcy/file/list')
    assert.ok(listCall.headers['mcloud-sign'], 'mcloud-sign header must be sent')
  } finally {
    if (prevPersonal === undefined) delete process.env.MCLOUD_PERSONAL_BASE
    else process.env.MCLOUD_PERSONAL_BASE = prevPersonal
    if (prevUser === undefined) delete process.env.MCLOUD_USER_BASE
    else process.env.MCLOUD_USER_BASE = prevUser
    if (prevOrch === undefined) delete process.env.MCLOUD_ORCH_BASE
    else process.env.MCLOUD_ORCH_BASE = prevOrch
    forgetAccount(auth)
    await rm(workDir, { recursive: true, force: true })
    await srv.close()
  }
})

test('drive tools follow DSH schema subset and enforce enabled/readOnly policies', async () => {
  const srv = await startFakeDriveServer()
  const prevPersonal = process.env.MCLOUD_PERSONAL_BASE
  const prevUser = process.env.MCLOUD_USER_BASE
  const prevOrch = process.env.MCLOUD_ORCH_BASE
  process.env.MCLOUD_PERSONAL_BASE = srv.url
  process.env.MCLOUD_USER_BASE = srv.url
  process.env.MCLOUD_ORCH_BASE = srv.url
  const auth = `Basic ${Buffer.from('mobile:13800138000:tooltoken123456', 'utf8').toString('base64')}`
  forgetAccount(auth)

  let policy = { enabled: true, readOnly: true }
  const tools = createDriveTools({
    readAuthorization: async () => auth,
    getPolicy: () => policy,
  })
  const byName = Object.fromEntries(tools.map((t) => [t.name, t]))

  // A tool parameter literally named `encrypted` makes some OpenAI-compatible
  // relays fail the entire request with response.failed / upstream_error.
  assert.ok('withExtractCode' in byName.mcloud_drive_share.parameters.properties)
  assert.ok(!('encrypted' in byName.mcloud_drive_share.parameters.properties))

  try {
    for (const tool of tools) {
      assertDshSchema(tool.parameters, `${tool.name}.parameters`)
      assertDshSchema(tool.output.schema, `${tool.name}.output.schema`)
      assert.equal(typeof tool.output.render, 'function')
    }

    // Reads (list, trash_list, share list) work under readOnly.
    const listed = await byName.mcloud_drive_browse.execute({ action: 'list', path: '/' }, { signal: new AbortController().signal })
    assert.equal(listed.items.length, 3)
    const trashed = await byName.mcloud_drive_browse.execute({ action: 'trash_list' }, { signal: new AbortController().signal })
    assert.equal(trashed.items.length, 1)
    const shares = await byName.mcloud_drive_share.execute({ action: 'list', kind: 'sent' }, { signal: new AbortController().signal })
    assert.equal(shares.items.length, 1)

    // Writes (mkdir, restore, upload, share create/cancel) fail under readOnly.
    await assert.rejects(
      () => byName.mcloud_drive_manage.execute({ action: 'mkdir', name: 'x' }, {}),
      /只读保护/,
    )
    await assert.rejects(
      () => byName.mcloud_drive_manage.execute({ action: 'restore', fileIds: ['trash-1'] }, {}),
      /只读保护/,
    )
    await assert.rejects(
      () => byName.mcloud_drive_upload.execute({ localPath: 'a.txt' }, {}),
      /只读保护/,
    )
    await assert.rejects(
      () => byName.mcloud_drive_share.execute({ action: 'create', path: '/hello.txt' }, {}),
      /只读保护/,
    )
    await assert.rejects(
      () => byName.mcloud_drive_share.execute({ action: 'cancel', linkId: 'LinkAbc123456' }, {}),
      /只读保护/,
    )

    // Turning off readOnly allows restore and share create/cancel.
    policy = { enabled: true, readOnly: false }
    const restored = await byName.mcloud_drive_manage.execute({ action: 'restore', fileIds: ['trash-1'] }, { signal: new AbortController().signal })
    assert.deepEqual(restored.restoredIds, ['trash-1'])
    const defaultShare = await byName.mcloud_drive_share.execute({ action: 'create', path: '/hello.txt' }, {})
    assert.equal(defaultShare.expiresDays, 7)
    assert.equal(defaultShare.passwd, '9x7k')
    const explicitShare = await byName.mcloud_drive_share.execute({ action: 'create', path: '/hello.txt', withExtractCode: false, expiresDays: 0 }, {})
    assert.equal(explicitShare.expiresDays, 0)
    assert.equal(explicitShare.passwd, '')
    const createdShare = await byName.mcloud_drive_share.execute({ action: 'create', path: '/hello.txt', withExtractCode: true, expiresDays: 7 }, { signal: new AbortController().signal })
    assert.equal(createdShare.linkId, 'LinkAbc123456')
    const cancelledShare = await byName.mcloud_drive_share.execute({ action: 'cancel', linkId: 'LinkAbc123456' }, { signal: new AbortController().signal })
    assert.deepEqual(cancelledShare.cancelledIds, ['LinkAbc123456'])

    // Turning off blocks even reads.
    policy = { enabled: false, readOnly: false }
    await assert.rejects(
      () => byName.mcloud_drive_browse.execute({ action: 'quota' }, {}),
      /已.*关闭/,
    )

    // Workspace path confinement for download and upload.
    policy = { enabled: true, readOnly: false }
    const wsDir = await mkdtemp(join(tmpdir(), 'mcloud-ws-'))
    const outsideDir = await mkdtemp(join(tmpdir(), 'mcloud-outside-'))
    try {
      const execCtx = { host: { cwd: wsDir }, signal: new AbortController().signal }
      await assert.rejects(
        () => byName.mcloud_drive_read.execute({ action: 'download', path: '/hello.txt', destPath: '../escape.txt' }, execCtx),
        /超出当前工作区/,
      )
      await assert.rejects(
        () => byName.mcloud_drive_read.execute({ action: 'download', path: '/hello.txt', destPath: join(outsideDir, 'out.txt') }, execCtx),
        /超出当前工作区/,
      )
      await assert.rejects(
        () => byName.mcloud_drive_upload.execute({ localPath: join(outsideDir, 'secret.txt') }, execCtx),
        /超出当前工作区/,
      )
      const okDl = await byName.mcloud_drive_read.execute({ action: 'download', path: '/hello.txt', destPath: 'inside/hello.txt' }, execCtx)
      assert.equal(okDl.savedPath, join(wsDir, 'inside', 'hello.txt'))
      await assert.rejects(
        () => byName.mcloud_drive_read.execute({ action: 'download', path: '/hello.txt', destPath: 'inside/hello.txt' }, execCtx),
        /已存在/,
      )
    } finally {
      await rm(wsDir, { recursive: true, force: true })
      await rm(outsideDir, { recursive: true, force: true })
    }

    // Remote non-HTTPS endpoint override must be rejected.
    process.env.MCLOUD_PERSONAL_BASE = 'http://evil.example.com'
    assert.throws(() => ENDPOINTS.personal, /https:\/\//)
    process.env.MCLOUD_PERSONAL_BASE = srv.url
  } finally {
    if (prevPersonal === undefined) delete process.env.MCLOUD_PERSONAL_BASE
    else process.env.MCLOUD_PERSONAL_BASE = prevPersonal
    if (prevUser === undefined) delete process.env.MCLOUD_USER_BASE
    else process.env.MCLOUD_USER_BASE = prevUser
    if (prevOrch === undefined) delete process.env.MCLOUD_ORCH_BASE
    else process.env.MCLOUD_ORCH_BASE = prevOrch
    forgetAccount(auth)
    await srv.close()
  }
})
