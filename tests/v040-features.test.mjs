/**
 * Offline unit & integration tests for v0.4.0 features:
 * - Token expiry warnings
 * - Multi-account pool, priority routing, and pre-output auto-failover
 * - Web search toggle
 * - Direct cloud drive file references ([mcloud-file:...])
 * - Agent Cloud Drive directory whitelist enforcement across all 5 tools
 * - Temporary chat attachment cleanup (/AI空间/AI助手/对话文件)
 * - Online file preview classification & security boundaries
 * - Host HTTP routes (accounts pool, chat prefs, preview headers, chunked upload)
 */

import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const tmpHome = mkdtempSync(join(tmpdir(), 'mcloud-v040-'))
process.env.DSH_HOME = tmpHome

const { normalizeCredential, tokenExpiryInfo } = await import('../src/credential.js')
const { createPoolAccountSpec, isFailoverError, normalizePoolMetas, pickDriveAccount, PRIMARY_ACCOUNT_ID, resolvePoolAccounts, selectChatCandidates } = await import('../src/pool.js')
const { MCloudAdapter } = await import('../src/adapter.js')
const { forgetAccount } = await import('../src/account.js')
const { collectAttachment, extractCloudFileRefs, formatCloudFileRef } = await import('../src/upload.js')
const { classifyPreviewFile, cleanupChatAttachments, readDrivePreview } = await import('../src/drive.js')
const { createDriveTools, isCloudPathAllowed, normalizeAllowedPaths } = await import('../src/drive-tools.js')
const { apply } = await import('../index.js')

test.after(() => rmSync(tmpHome, { recursive: true, force: true }))

function makeToken(phone, expiresAtMs, tag = 'tok') {
  const raw = `mobile:${phone}:${tag}|${expiresAtMs}`
  return Buffer.from(raw, 'utf8').toString('base64')
}

const okJson = (data) => Response.json({ success: true, data })

test('tokenExpiryInfo reports unknown, ok, expiring (<=3d), and expired accurately', () => {
  const now = Date.UTC(2026, 11, 30, 10, 0, 0)
  assert.equal(tokenExpiryInfo(null, { now }).status, 'unknown')
  assert.equal(tokenExpiryInfo({ expiresAt: null }, { now }).status, 'unknown')

  const okCred = normalizeCredential(makeToken('13800138000', now + 10 * 86400_000)).credential
  const okInfo = tokenExpiryInfo(okCred, { now })
  assert.equal(okInfo.status, 'ok')
  assert.equal(okInfo.remainingDays, 10)

  const warnCred = normalizeCredential(makeToken('13800138001', now + 2 * 86400_000)).credential
  const warnInfo = tokenExpiryInfo(warnCred, { now })
  assert.equal(warnInfo.status, 'expiring')
  assert.equal(warnInfo.remainingDays, 2)

  const expCred = normalizeCredential(makeToken('13800138002', now - 1000)).credential
  const expInfo = tokenExpiryInfo(expCred, { now })
  assert.equal(expInfo.status, 'expired')
  assert.equal(expInfo.remainingDays, 0)
})

test('multi-account pool resolves credentials, routes around exhausted/busy accounts, and respects preferred account', async () => {
  const now = Date.UTC(2026, 11, 30, 10, 0, 0)
  const t1 = makeToken('13800138001', now + 20 * 86400_000, 'a1')
  const t2 = makeToken('13800138002', now + 2 * 86400_000, 'a2')
  const t3 = makeToken('13800138003', now - 5000, 'a3')
  const spec2 = createPoolAccountSpec({ existingIds: [PRIMARY_ACCOUNT_ID], label: 'Backup' })
  const spec3 = createPoolAccountSpec({ existingIds: [PRIMARY_ACCOUNT_ID, spec2.id], label: 'Expired' })
  const store = new Map([
    ['MCLOUD_API_KEY', t1],
    [spec2.credentialRef, t2],
    [spec3.credentialRef, t3],
  ])
  const credentials = {
    resolve: async (ref) => (store.has(ref) ? { value: store.get(ref) } : undefined),
  }
  const rawAccounts = normalizePoolMetas([
    { id: PRIMARY_ACCOUNT_ID, label: 'Main', credentialRef: 'MCLOUD_API_KEY', enabled: true, priority: 0 },
    { ...spec2, priority: 1 },
    { ...spec3, priority: 2 },
  ], 'MCLOUD_API_KEY')
  const pool = await resolvePoolAccounts({ credentials, primaryRef: 'MCLOUD_API_KEY', rawAccounts, now })
  assert.equal(pool.length, 3)
  assert.equal(pool[0].usable, true)
  assert.equal(pool[1].usable, true)
  assert.equal(pool[1].expiry.status, 'expiring')
  assert.equal(pool[2].usable, false)
  assert.equal(pool[2].expiry.status, 'expired')

  // Primary is exhausted (balance=0) -> Backup promoted ahead of Primary
  const routed = selectChatCandidates(pool, {
    balanceOf: (auth) => (auth === pool[0].authorization ? 0 : 500_000),
  })
  assert.deepEqual(routed.map((a) => a.id), [spec2.id, PRIMARY_ACCOUNT_ID])

  // Preferred account takes precedence
  const preferred = selectChatCandidates(pool, { preferredAccountId: PRIMARY_ACCOUNT_ID })
  assert.equal(preferred[0].id, PRIMARY_ACCOUNT_ID)

  // Drive default selection
  const picked = pickDriveAccount(pool, { defaultDriveAccountId: spec2.id })
  assert.equal(picked.id, spec2.id)
  assert.equal(isFailoverError({ code: 'RATE_LIMIT', status: 429 }), true)
  assert.equal(isFailoverError({ code: 'CONTEXT_WINDOW_EXCEEDED', status: 400 }), false)
})

test('MCloudAdapter fails over cleanly before output and respects webSearchEnabled=false', async (t) => {
  const auth1 = `Basic ${makeToken('13800138011', Date.now() + 86400_000 * 10, 'f1')}`
  const auth2 = `Basic ${makeToken('13800138012', Date.now() + 86400_000 * 10, 'f2')}`
  t.after(() => { forgetAccount(auth1); forgetAccount(auth2) })

  const chatBodies = []
  const configBodies = []
  const models = [{ modelCode: 'm1', description: 'Model 1', maxInputLength: 40000, enableSetThinking: true, defaultMode: 0 }]
  t.mock.method(globalThis, 'fetch', async (url, { headers, body }) => {
    const auth = headers.authorization
    if (url.endsWith('/user/getUser')) return okJson({ userDomainId: auth === auth1 ? 'u1' : 'u2' })
    if (url.endsWith('/agent/list')) return okJson({ agentList: [{ agentId: 'lingxi', modelList: models }] })
    if (url.endsWith('/agent/config/get')) return okJson({ modelList: models })
    if (url.endsWith('/chat/config')) {
      configBodies.push({ auth, body: JSON.parse(body) })
      return okJson({})
    }
    if (url.endsWith('/chat/v2/add')) {
      chatBodies.push({ auth, body: JSON.parse(body) })
      if (auth === auth1) {
        return new Response(JSON.stringify({ success: false, message: '额度不足' }), {
          status: 429,
          headers: { 'content-type': 'application/json' },
        })
      }
      const frame = `data: ${JSON.stringify({ data: { sessionId: 'sess-acc2', flowResult: { outContent: 'backup ok', modelType: 'm1' } } })}\n`
      return new Response(frame, { headers: { 'content-type': 'text/event-stream' } })
    }
    throw new Error(`unexpected url ${url}`)
  })

  const failed = []
  const adapter = new MCloudAdapter({
    displayName: '灵犀',
    readCredential: async () => ({ authorization: auth1 }),
    readCandidates: async () => [{ id: 'primary', authorization: auth1 }, { id: 'acc2', authorization: auth2 }],
    autoFailover: () => true,
    webSearchEnabled: () => false,
    onAccountFailure: (cand, err) => failed.push([cand.id, err.code]),
  })

  const chunks = []
  for await (const c of adapter.stream({
    provider: 'mcloud',
    model: 'm1',
    sessionId: 'local-1',
    messages: [{ id: 'u1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'hello' }] }],
  })) chunks.push(c)

  assert.equal(chunks.find((c) => c.type === 'text-delta')?.text, 'backup ok')
  assert.deepEqual(failed, [['primary', 'RATE_LIMIT']])
  assert.equal(chatBodies.length, 2)
  assert.equal(chatBodies[1].auth, auth2)
  assert.equal(chatBodies[1].body.dialogueInput.enableForceNetworkSearch, false)
  assert.equal(configBodies.at(-1).body.networkSearchStatus, false)
})

test('direct cloud file references attach without uploading bytes', async () => {
  const ref = formatCloudFileRef({ fileId: 'cid-99', name: 'chart.png', path: '/AI空间/chart.png', accountId: 'acc_2' })
  const parsed = extractCloudFileRefs([{ type: 'text', text: `请分析 ${ref}` }])
  assert.equal(parsed.length, 1)
  assert.equal(parsed[0].fileId, 'cid-99')
  assert.equal(parsed[0].accountId, 'acc_2')

  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push(url)
    if (url.endsWith('/hcy/file/list')) {
      const body = JSON.parse(init.body)
      if (body.parentFileId === '/') return okJson({ items: [{ fileId: 'dir-ai', name: 'AI空间', type: 'folder' }] })
      if (body.parentFileId === 'dir-ai') return okJson({ items: [{ fileId: 'cid-doc', name: 'spec.pdf', type: 'file', size: 123 }] })
    }
    throw new Error(`should not upload: ${url}`)
  }
  const att = await collectAttachment({
    authorization: 'Basic test',
    content: [{ type: 'text', text: `${ref} 和 [mcloud-file:path=/AI空间/spec.pdf]` }],
    fetchImpl,
  })
  assert.deepEqual(att.fileList, [
    { fileId: 'cid-99', name: 'chart.png' },
    { fileId: 'cid-doc', name: 'spec.pdf' },
  ])
  assert.deepEqual(att.attachmentTypeList.sort(), [3, 5])
  assert.ok(!calls.some((u) => u.includes('/hcy/file/create')), 'must not re-upload referenced cloud files')
})

test('directory whitelist blocks outside paths, unverified fileIds, and recycle bin across all 5 drive tools', async () => {
  assert.deepEqual(normalizeAllowedPaths(['/AI空间/', '/AI空间', '/DSH工作区']), ['/AI空间', '/DSH工作区'])
  assert.equal(isCloudPathAllowed('/AI空间/a.txt', ['/AI空间']), true)
  assert.equal(isCloudPathAllowed('/AI空间2/a.txt', ['/AI空间']), false)
  assert.equal(isCloudPathAllowed('/Private/a.txt', ['/AI空间']), false)

  const fetchImpl = async (url, init) => {
    const body = init?.body ? JSON.parse(init.body) : {}
    if (url.endsWith('/user/getUser')) return okJson({ userDomainId: 'u1' })
    if (url.endsWith('/user/disk/quota/detail')) return okJson({ diskSize: 1024, freeDiskSize: 512 })
    if (url.endsWith('/hcy/file/list')) {
      if (body.parentFileId === '/') return okJson({ items: [{ fileId: 'dir-ai', name: 'AI空间', type: 'folder' }, { fileId: 'dir-priv', name: 'Private', type: 'folder' }] })
      if (body.parentFileId === 'dir-ai') return okJson({ items: [{ fileId: 'f-ok', name: 'note.txt', type: 'file', size: 5 }] })
    }
    if (url.endsWith('/hcy/file/getDownloadUrl')) return okJson({ url: 'https://fixture.invalid/note.txt' })
    if (url === 'https://fixture.invalid/note.txt') return new Response('hello')
    if (url.endsWith('/hcy/file/create')) return okJson({ fileId: 'dir-sub', name: body.name })
    return okJson({})
  }

  const authHeader = `Basic ${makeToken('13800138000', Date.now() + 86400_000)}`
  const tools = createDriveTools({
    readAuthorization: async () => authHeader,
    getPolicy: () => ({ enabled: true, readOnly: false, allowedPaths: ['/AI空间'] }),
    fetchImpl,
  })
  const byName = Object.fromEntries(tools.map((tool) => [tool.name, tool]))

  // quota exposes allowedPaths
  const quota = await byName.mcloud_drive_browse.execute({ action: 'quota' }, {})
  assert.deepEqual(quota.allowedPaths, ['/AI空间'])

  // blocked root / outside / unverified fileId / trash_list / restore
  await assert.rejects(() => byName.mcloud_drive_browse.execute({ action: 'list' }, {}), /目录白名单/)
  await assert.rejects(() => byName.mcloud_drive_browse.execute({ action: 'list', path: '/Private' }, {}), /白名单/)
  await assert.rejects(() => byName.mcloud_drive_browse.execute({ action: 'trash_list' }, {}), /白名单/)
  await assert.rejects(() => byName.mcloud_drive_read.execute({ action: 'read_text', fileId: 'secret-id' }, {}), /未确认归属路径/)
  await assert.rejects(() => byName.mcloud_drive_manage.execute({ action: 'restore', fileIds: ['trash-1'] }, {}), /白名单/)
  await assert.rejects(() => byName.mcloud_drive_manage.execute({ action: 'mkdir', name: 'x', parentPath: '/Private' }, {}), /白名单/)
  await assert.rejects(() => byName.mcloud_drive_share.execute({ action: 'create', path: '/Private/a.txt' }, {}), /白名单/)

  // listing /AI空间 succeeds and verifies f-ok for subsequent fileId access
  const listed = await byName.mcloud_drive_browse.execute({ action: 'list', path: '/AI空间' }, {})
  assert.equal(listed.items[0].fileId, 'f-ok')
  const readRes = await byName.mcloud_drive_read.execute({ action: 'read_text', fileId: 'f-ok' }, {})
  assert.equal(readRes.text, 'hello')

  // mkdir inside /AI空间 allowed, moving out to /Private blocked
  const created = await byName.mcloud_drive_manage.execute({ action: 'mkdir', name: 'sub', parentPath: '/AI空间' }, {})
  assert.equal(created.fileId, 'dir-sub')
  await assert.rejects(() => byName.mcloud_drive_manage.execute({ action: 'move', fileId: 'f-ok', toParentPath: '/Private' }, {}), /白名单/)
})

test('cleanupChatAttachments filters by age, respects dryRun, and only trashes matched files', async () => {
  const now = Date.UTC(2026, 11, 30, 12, 0, 0)
  const trashed = []
  const fetchImpl = async (url, init) => {
    const body = init?.body ? JSON.parse(init.body) : {}
    if (url.endsWith('/hcy/file/list')) {
      if (body.parentFileId === '/') return okJson({ items: [{ fileId: 'd1', name: 'AI空间', type: 'folder' }] })
      if (body.parentFileId === 'd1') return okJson({ items: [{ fileId: 'd2', name: 'AI助手', type: 'folder' }] })
      if (body.parentFileId === 'd2') return okJson({ items: [{ fileId: 'd3', name: '对话文件', type: 'folder' }] })
      if (body.parentFileId === 'd3') {
        return okJson({
          items: [
            { fileId: 'old1', name: 'old.png', type: 'file', size: 1000, updatedAt: new Date(now - 10 * 86400_000).toISOString() },
            { fileId: 'new1', name: 'new.png', type: 'file', size: 2000, updatedAt: new Date(now - 1 * 86400_000).toISOString() },
            { fileId: 'sub1', name: 'keep-dir', type: 'folder', size: 0, updatedAt: new Date(now - 30 * 86400_000).toISOString() },
          ],
        })
      }
    }
    if (url.endsWith('/hcy/recyclebin/batchTrash')) {
      trashed.push(...body.fileIds)
      return okJson({})
    }
    throw new Error(`unexpected ${url}`)
  }

  const preview = await cleanupChatAttachments({ authorization: 'Basic x', olderThanDays: 7, dryRun: true, now, fetchImpl })
  assert.equal(preview.folderExists, true)
  assert.equal(preview.totalCount, 2)
  assert.equal(preview.matchedCount, 1)
  assert.equal(preview.trashedIds.length, 0)
  assert.deepEqual(trashed, [])

  const cleaned = await cleanupChatAttachments({ authorization: 'Basic x', olderThanDays: 7, dryRun: false, now, fetchImpl })
  assert.deepEqual(cleaned.trashedIds, ['old1'])
  assert.deepEqual(trashed, ['old1'])
})

test('online preview classifies safe formats, blocks SVG, and enforces image byte cap', async () => {
  assert.deepEqual(classifyPreviewFile('photo.PNG'), { kind: 'image', mediaType: 'image/png' })
  assert.deepEqual(classifyPreviewFile('README.md'), { kind: 'text', mediaType: 'text/plain; charset=utf-8' })
  assert.equal(classifyPreviewFile('evil.svg').kind, 'unsupported')
  assert.equal(classifyPreviewFile('archive.zip').kind, 'unsupported')

  const fetchImpl = async (url) => {
    if (url.endsWith('/hcy/file/getDownloadUrl')) return okJson({ url: 'https://fixture.invalid/pic.png' })
    if (url === 'https://fixture.invalid/pic.png') return new Response(Buffer.alloc(200_000, 1))
    throw new Error(url)
  }
  await assert.rejects(
    () => readDrivePreview({ authorization: 'Basic x', fileId: 'p1', name: 'pic.png', maxImageBytes: 64 * 1024, fetchImpl }),
    /上限/,
  )
})

test('host HTTP routes manage account pool, chat prefs, preview security headers, and chunked upload sessions', async (t) => {
  const credStore = new Map([
    ['MCLOUD_API_KEY', makeToken('13800138000', Date.now() + 20 * 86400_000, 'main')],
  ])
  const routes = new Map()
  const disposers = []
  const ctx = {
    fiber: { entry: { options: { id: 'mcloud-lingxi' } } },
    llm: { registerAdapter: () => () => {}, registerConfigurableProviders: () => () => {} },
    commands: { register: () => () => {} },
    tools: { register: () => () => {} },
    connection: {
      fetch: {
        register(def) {
          routes.set(def.path, def)
          return () => routes.delete(def.path)
        },
      },
    },
    get: (name) => (name === 'credentials'
      ? {
        resolve: async (ref) => (credStore.has(ref) ? { value: credStore.get(ref) } : undefined),
        set: async (ref, val) => { credStore.set(ref, val) },
        unset: async (ref) => { credStore.delete(ref) },
      }
      : undefined),
    effect(run) {
      const d = run()
      if (typeof d === 'function') disposers.push(d)
      return d
    },
    inject(_deps, run) { run(this) },
    emit() {},
  }
  t.after(() => { for (const d of disposers) d() })

  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.endsWith('/user/getUser')) return okJson({ userDomainId: 'u1' })
    if (url.endsWith('/agent/list')) return okJson({ agentList: [{ agentId: 'lingxi', modelList: [{ modelCode: 'm1', description: 'M1' }] }] })
    if (url.endsWith('/agent/config/get')) return okJson({ modelList: [] })
    if (url.endsWith('/queryAvailableBenefitV2')) return okJson({ userAvailableBenefitList: [{ benefitNo: 'RHR135', benefitValue: 10000, benefitUsed: 1000 }] })
    if (url.endsWith('/hcy/file/getDownloadUrl')) return okJson({ url: 'https://fixture.invalid/a.png' })
    if (url === 'https://fixture.invalid/a.png') return new Response(Buffer.from([0x89, 0x50, 0x4e, 0x47]))
    if (url.endsWith('/hcy/file/create')) return okJson({ fileId: 'up-1', rapidUpload: true, fileName: 'big.bin' })
    return okJson({})
  })

  apply(ctx, { displayName: '移动云盘灵犀', allowBrowserLogin: true, enableDriveTools: true, account: { apiKeyEnv: '' } })

  // 1. Add backup account, reorder, remove
  const backupTok = makeToken('13900139000', Date.now() + 2 * 86400_000, 'bak')
  const addRes = await routes.get('/api/mcloud-lingxi/accounts').fetch(new Request('http://localhost/api/mcloud-lingxi/accounts', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ op: 'add', label: 'Backup', token: backupTok }),
  }))
  assert.equal(addRes.status, 200)
  const addBody = await addRes.json()
  assert.equal(addBody.status.accounts.length, 2)
  assert.equal(addBody.status.expiringCount, 1)
  assert.equal(addBody.status.credits.balance, 18000)

  // 2. Web search toggle
  const chatRes = await routes.get('/api/mcloud-lingxi/chat').fetch(new Request('http://localhost/api/mcloud-lingxi/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ webSearchEnabled: false }),
  }))
  assert.equal((await chatRes.json()).chat.webSearchEnabled, false)

  // 3. Raw image preview includes strict security headers
  const rawPrev = await routes.get('/api/mcloud-lingxi/drive/preview').fetch(
    new Request('http://localhost/api/mcloud-lingxi/drive/preview?mode=raw&fileId=f1&name=a.png'),
  )
  assert.equal(rawPrev.status, 200)
  assert.equal(rawPrev.headers.get('content-type'), 'image/png')
  assert.equal(rawPrev.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(rawPrev.headers.get('content-security-policy'), "default-src 'none'")

  // 4. Chunked upload init -> 2 chunks -> finish
  const initRes = await routes.get('/api/mcloud-lingxi/drive/upload/init').fetch(new Request('http://localhost/api/mcloud-lingxi/drive/upload/init', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ fileName: 'big.bin', size: 10, parentFileId: '/' }),
  }))
  assert.equal(initRes.status, 200)
  const { uploadId } = await initRes.json()
  const c0 = await routes.get('/api/mcloud-lingxi/drive/upload/chunk').fetch(new Request('http://localhost/api/mcloud-lingxi/drive/upload/chunk', {
    method: 'POST',
    headers: { 'x-mcloud-upload-id': uploadId, 'x-mcloud-chunk-index': '0' },
    body: Buffer.from('hello'),
  }))
  assert.equal(c0.status, 200)
  const c1 = await routes.get('/api/mcloud-lingxi/drive/upload/chunk').fetch(new Request('http://localhost/api/mcloud-lingxi/drive/upload/chunk', {
    method: 'POST',
    headers: { 'x-mcloud-upload-id': uploadId, 'x-mcloud-chunk-index': '1' },
    body: Buffer.from('world'),
  }))
  assert.equal(c1.status, 200)
  const fin = await routes.get('/api/mcloud-lingxi/drive/upload/finish').fetch(new Request('http://localhost/api/mcloud-lingxi/drive/upload/finish', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ uploadId }),
  }))
  assert.equal(fin.status, 200)
  const finBody = await fin.json()
  assert.equal(finBody.fileId, 'up-1')
  assert.equal(finBody.rapid, true)

  // 5. Remove backup account clears its credential from store
  const rmRes = await routes.get('/api/mcloud-lingxi/accounts').fetch(new Request('http://localhost/api/mcloud-lingxi/accounts', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ op: 'remove', id: addBody.accountId }),
  }))
  assert.equal(rmRes.status, 200)
  assert.equal(credStore.size, 1)
})
