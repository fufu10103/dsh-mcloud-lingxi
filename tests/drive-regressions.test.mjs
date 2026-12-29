/** Offline regression tests: injected responses and disposable local files only. */
import assert from 'node:assert/strict'
import { mkdtemp, open, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { downloadDriveFile, resolveCloudPath, searchDrive } from '../src/drive.js'

const authorization = 'offline-fixture'
const ok = (data) => Response.json({ success: true, data })
const downloadUrl = 'https://fixture.invalid/document'

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'mcloud-drive-regression-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const destPath = join(dir, 'saved.txt')
  await writeFile(destPath, 'original')

  function download(response, options = {}) {
    const fetchImpl = async (url) => {
      if (url.endsWith('/hcy/file/list')) {
        return ok({ items: [{ fileId: 'doc', name: 'doc.txt', type: 'file', size: 8 }] })
      }
      if (url.endsWith('/hcy/file/getDownloadUrl')) return ok({ url: downloadUrl })
      assert.equal(url, downloadUrl)
      return response
    }
    return downloadDriveFile({ authorization, fileId: 'doc', destPath, overwrite: true, fetchImpl, ...options })
  }
  async function check(expected = 'original') {
    assert.equal(await readFile(destPath, 'utf8'), expected)
    assert.deepEqual(await readdir(dir), ['saved.txt'], 'no partial files should remain')
  }
  return { dir, destPath, download, check }
}

test('an interrupted overwrite preserves the original even while the transfer is running', async (t) => {
  const { dir, destPath, download, check } = await fixture(t)
  let first = true
  const body = new ReadableStream({
    async pull(controller) {
      if (first) {
        first = false
        controller.enqueue(Buffer.from('part 1'))
        return
      }
      assert.equal(await readFile(destPath, 'utf8'), 'original')
      assert.equal((await readdir(dir)).length, 2, 'temporary file must be in the target directory')
      controller.error(new Error('connection lost'))
    },
  }, { highWaterMark: 0 })
  await assert.rejects(download(new Response(body)), /connection lost/)
  await check()
})

test('abort cancels a stalled read and discards the temporary file', { timeout: 3000 }, async (t) => {
  const { download, check } = await fixture(t)
  const controller = new AbortController()
  let cancelled = false
  const body = new ReadableStream({
    pull() { controller.abort(new Error('user cancelled')) },
    cancel() { cancelled = true },
  }, { highWaterMark: 0 })
  await assert.rejects(download(new Response(body), { signal: controller.signal }), /user cancelled/)
  assert.equal(cancelled, true)
  await check()
})

test('early EOF, unexpected partial responses and oversized streams cannot replace old content', async (t) => {
  const { download, check } = await fixture(t)
  await assert.rejects(download(new Response('short', { headers: { 'content-length': '8' } })), /不完整/)
  await assert.rejects(download(new Response('short'), { fileId: undefined, path: '/doc.txt' }), /不完整/)
  await assert.rejects(download(new Response('short', { status: 206 })), /不完整/)
  await assert.rejects(download(new Response('x'.repeat(1025)), { maxBytes: 1024 }), /上限/)
  await assert.rejects(download(new Response('x'.repeat(5)), { maxBytes: 4 }), /上限/)
  await check()
})

test('without overwrite, existing files are never touched and failed new downloads are removed', async (t) => {
  const { dir, download, check } = await fixture(t)
  await assert.rejects(download(new Response('new'), { overwrite: undefined }), /已存在/)
  const partial = new Response('x', { headers: { 'content-length': '3' } })
  await assert.rejects(download(partial, { overwrite: false, destPath: join(dir, 'other.txt') }), /不完整/)
  await check()
})

test('short writes are retried, zero progress aborts, and successful overwrite is complete', async (t) => {
  const { destPath, download, check } = await fixture(t)
  const handle = await open(destPath, 'r')
  const prototype = Object.getPrototypeOf(handle)
  await handle.close()
  const write = prototype.write
  let stalled = true
  t.mock.method(prototype, 'write', async function (buf, offset, length) {
    if (stalled) return { bytesWritten: 0 }
    return write.call(this, buf, offset, Math.min(2, length))
  })
  await assert.rejects(download(new Response('abcdefgh')), /写入不完整/)
  await check()
  stalled = false
  const result = await download(new Response('abcdefgh', { headers: { 'content-length': '8' } }))
  assert.equal(result.size, 8)
  assert.equal(result.savedPath, destPath)
  await check('abcdefgh')
})

function listing(page) {
  return async (url, init) => {
    assert.ok(url.endsWith('/hcy/file/list'))
    const { parentFileId, pageInfo } = JSON.parse(init.body)
    return ok(page(parentFileId, pageInfo.pageCursor))
  }
}

const tree = {
  '/': [{ name: 'docs', fileId: 'd', type: 'folder' }],
  d: [{ name: 'more', fileId: 'm', type: 'folder' }],
  m: [{ name: 'Report.txt', fileId: 'r', type: 'file' }],
}
const listTree = listing((id) => ({ items: tree[id] }))
const search = (options) => searchDrive({ authorization, query: 'report', fetchImpl: listTree, ...options })

test('depth zero stays in the requested folder, including when using fileId', async () => {
  const result = await search({ fileId: 'd', maxDepth: 0 })
  assert.equal(result.scannedDirs, 1)
  assert.equal(result.truncated, false)
  assert.deepEqual(result.matches, [])
})

test('ID-based search returns absolute paths only when the base is known', async () => {
  for (const [options, expected] of [
    [{ fileId: '/' }, '/docs/more/Report.txt'],
    [{ path: '/docs' }, '/docs/more/Report.txt'],
    [{ fileId: 'd', path: '/docs/' }, '/docs/more/Report.txt'],
    [{ fileId: 'd' }, 'more/Report.txt'],
    [{ fileId: 'd', path: '/' }, 'more/Report.txt'],
  ]) {
    const result = await search(options)
    assert.equal(result.matches[0].path, expected)
  }
})

function paged(count) {
  return listing((_id, cursor) => {
    const page = Number(cursor || 1)
    return {
      items: [{ fileId: `f${page}`, name: `file-${page}`, type: 'file' }],
      nextPageCursor: page < count ? String(page + 1) : '',
    }
  })
}

test('search reaches page six and marks only unfinished scans as truncated', async () => {
  const complete = await search({ fetchImpl: paged(6), query: 'file-6', maxResults: 1 })
  assert.equal(complete.matches[0].fileId, 'f6')
  assert.equal(complete.truncated, false)
  assert.equal((await search({ fetchImpl: paged(7), query: 'file-6', maxResults: 1 })).truncated, true)
  assert.equal((await search({ fetchImpl: paged(20) })).truncated, false)
  assert.equal((await search({ fetchImpl: paged(21) })).truncated, true)
  assert.equal((await search({ maxDirs: 1 })).truncated, true)
})

test('repeated cursors stop quickly instead of duplicating an entire sequence', async () => {
  let requests = 0
  const fetchImpl = listing(() => {
    requests += 1
    return { items: [], nextPageCursor: 'same' }
  })
  assert.equal((await search({ fetchImpl })).truncated, true)
  assert.equal(requests, 2)
  await assert.rejects(resolveCloudPath({ authorization, path: '/missing', fetchImpl }), /游标重复/)
})

test('the total page budget bounds searches across many folders', async () => {
  let requests = 0
  const fetchImpl = listing((id, cursor) => {
    requests += 1
    if (id === '/') {
      return { items: Array.from({ length: 15 }, (_, i) => ({ type: 'folder', fileId: `d${i}`, name: `dir${i}` })) }
    }
    const page = Number(cursor || 1)
    return { items: [], nextPageCursor: page < 20 ? String(page + 1) : '' }
  })
  const result = await search({ fetchImpl })
  assert.equal(requests, 200)
  assert.equal(result.truncated, true)
})

test('path lookup distinguishes an exhausted listing from the page limit', async () => {
  const lookup = (path, pages) => resolveCloudPath({ authorization, path, fetchImpl: paged(pages) })
  assert.equal((await lookup('/file-20', 21)).fileId, 'f20')
  await assert.rejects(lookup('/file-21', 20), /路径不存在/)
  await assert.rejects(lookup('/file-21', 21), { code: 'DRIVE_PATH_PAGE_LIMIT', message: /分页上限/ })
})
