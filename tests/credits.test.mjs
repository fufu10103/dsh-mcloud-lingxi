import { test } from 'node:test'
import assert from 'node:assert/strict'

// 本测试用假 fetch，不需要真实账号/网络。必须在 import credits 之前装好。
let calls = 0
globalThis.fetch = async () => {
  calls += 1
  return {
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ success: true, data: { userAvailableBenefitList: [{ benefitNo: 'RHR135', benefitValue: 1000, benefitUsed: 200 }] } }),
  }
}

const { createCreditReader } = await import('../src/credits.js')

test('解析 granted/used/balance', async () => {
  const reader = createCreditReader({ ttlMs: 60_000 })
  const r = await reader.read({ authorization: 'Basic aaa', userId: 'u1' })
  assert.deepEqual(r, { granted: 1000, used: 200, balance: 800 })
  assert.equal(calls, 1)
})

test('TTL 内命中缓存，force 绕过', async () => {
  const reader = createCreditReader({ ttlMs: 60_000 })
  await reader.read({ authorization: 'Basic b', userId: 'u' })
  const before = calls
  await reader.read({ authorization: 'Basic b', userId: 'u' })
  assert.equal(calls, before)
  await reader.read({ authorization: 'Basic b', userId: 'u', force: true })
  assert.equal(calls, before + 1)
})

test('并发单飞只打一次上游', async () => {
  const reader = createCreditReader({ ttlMs: 60_000 })
  calls = 0
  const key = 'Basic ' + Math.random().toString(36).slice(2)
  const many = await Promise.all([reader.read({ authorization: key, userId: 'u' }), reader.read({ authorization: key, userId: 'u' }), reader.read({ authorization: key, userId: 'u' })])
  assert.equal(calls, 1)
  assert.ok(many.every((x) => x.balance === 800))
})

test('无 RHR135 时抛错（供上层降级 creditsError）', async () => {
  globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ success: true, data: { userAvailableBenefitList: [] } }) })
  const reader = createCreditReader({ ttlMs: 1 })
  await assert.rejects(reader.read({ authorization: 'Basic empty' + Math.random(), userId: 'u' }))
})
