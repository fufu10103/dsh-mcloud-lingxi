import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = mkdtempSync(join(tmpdir(), 'mcloud-prefs-'))
process.env.DSH_HOME = home
const { readPrefs, writePrefs } = await import('../src/prefs.js')

test('无文件时返回空对象', () => {
  assert.deepEqual(readPrefs(), {})
})

test('写入会过滤非字符串模型 id 与非数字倍率，并保留旧键', () => {
  const w = writePrefs({ showCreditDock: false, enabledModels: ['a', 'b', 3], modelRatios: { a: 0.18, b: 'x' } })
  assert.equal(w.showCreditDock, false)
  assert.deepEqual(w.enabledModels, ['a', 'b'])
  assert.equal(w.modelRatios.a, 0.18)
  assert.ok(!('b' in w.modelRatios))
  const w2 = writePrefs({ showModelDetail: false })
  assert.equal(w2.showModelDetail, false)
  assert.equal(w2.showCreditDock, false)
  assert.deepEqual(readPrefs().enabledModels, ['a', 'b'])
})

test.after(() => rmSync(home, { recursive: true, force: true }))
