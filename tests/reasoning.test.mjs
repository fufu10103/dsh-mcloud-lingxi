/**
 * Reasoning levels.
 *
 * The gateway has no effort parameter, so a level that changed nothing would be
 * a control that lies. Each level must therefore change something observable:
 * `off` withholds the thinking request, and every other level adds its own
 * depth instruction to the system text. These tests pin both halves.
 */

import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'

import { MCloudAdapter, depthInstructionOf } from '../src/adapter.js'
import { forgetAccount } from '../src/account.js'

const MODELS = [
  { modelCode: 'blian_qwen38_max', description: 'Qwen3.8-Max', maxInputLength: 40000, enableSetThinking: true, defaultMode: 1 },
  { modelCode: 'jiutian', description: '九天大模型', maxInputLength: 9000, enableSetThinking: false },
]

function userMessage(text) {
  return { id: `u-${Math.random()}`, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] }
}

/** A gateway that records each chat body and answers with one word. */
async function withGateway(run) {
  const recorded = []
  const server = createServer((request, response) => {
    let raw = ''
    request.on('data', (chunk) => { raw += chunk })
    request.on('end', () => {
      const url = request.url ?? ''
      recorded.push({ url, body: raw ? JSON.parse(raw) : {} })
      const json = (payload) => {
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(JSON.stringify(payload))
      }
      if (url.includes('/user/getUser')) return json({ success: true, data: { userDomainId: 'u1' } })
      if (url.includes('/agent/config/get')) return json({ success: true, data: { modelList: MODELS, imageModelInfoList: [], videoModelInfoList: [] } })
      if (url.includes('/agent/list')) return json({ success: true, data: { agentList: [{ agentId: 'lingxi', modelList: MODELS }] } })
      if (url.includes('/chat/config') && !url.includes('/v2/add')) return json({ success: true })
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.write(`data: ${JSON.stringify({ success: true, data: { flowResult: { outContent: '好' } } })}\n`)
      response.end()
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  process.env.MCLOUD_AI_BASE = base
  process.env.MCLOUD_USER_BASE = base
  try {
    await run(recorded)
  } finally {
    await new Promise((resolve) => server.close(resolve))
    process.env.MCLOUD_AI_BASE = ''
    process.env.MCLOUD_USER_BASE = ''
    forgetAccount('Basic tokentokentokentoken')
  }
}

function adapter() {
  return new MCloudAdapter({
    displayName: '灵犀',
    readCredential: async () => ({ authorization: 'Basic tokentokentokentoken' }),
  })
}

async function send(recorded, options) {
  recorded.length = 0
  const chunks = []
  for await (const chunk of adapter().stream({
    provider: 'mcloud',
    model: 'blian_qwen38_max',
    messages: [userMessage('问题')],
    ...options,
  })) chunks.push(chunk)
  return recorded.find((entry) => entry.url.includes('/chat/v2/add'))?.body
}

test('a thinking-capable model advertises five levels', async () => {
  const model = await adapter().resolveModel('mcloud', 'blian_qwen38_max')
  const ids = model.reasoning.efforts.map((effort) => effort.id)
  assert.deepEqual(ids, ['off', 'low', 'medium', 'high', 'max'])
  assert.equal(model.reasoning.defaultEffort, 'medium')
})

test('a model without the capability bit advertises no control at all', async () => {
  // The account reports enableSetThinking false for jiutian, which is the fact
  // that hides the control instead of offering a switch that does nothing.
  await withGateway(async () => {
    const model = await adapter().resolveModel('mcloud', 'jiutian')
    assert.equal(model.reasoning, undefined)
  })
})

test('each level maps to its own depth instruction', () => {
  assert.equal(depthInstructionOf('medium'), '')
  assert.notEqual(depthInstructionOf('low'), '')
  assert.notEqual(depthInstructionOf('high'), '')
  assert.notEqual(depthInstructionOf('max'), '')
  const all = ['low', 'high', 'max'].map(depthInstructionOf)
  assert.equal(new Set(all).size, 3, 'each level must say something different')
})

test('off withholds the thinking request', async () => {
  await withGateway(async (recorded) => {
    const body = await send(recorded, { reasoningEffort: 'off' })
    assert.equal(body.dialogueInput.enableModelThinking, false)
  })
})

test('every thinking level enables the request', async () => {
  for (const level of ['low', 'medium', 'high', 'max']) {
    await withGateway(async (recorded) => {
      const body = await send(recorded, { reasoningEffort: level })
      assert.equal(body.dialogueInput.enableModelThinking, true, `${level} should think`)
    })
  }
})

test('the depth instruction reaches the prompt, not the dialogue', async () => {
  await withGateway(async (recorded) => {
    const body = await send(recorded, { reasoningEffort: 'max' })
    assert.match(body.dialogueInput.prompt, /尽量充分推理/)
    assert.doesNotMatch(body.dialogueInput.dialogue, /尽量充分推理/)
  })
})

test('the default level adds no instruction', async () => {
  await withGateway(async (recorded) => {
    const body = await send(recorded, {})
    assert.doesNotMatch(body.dialogueInput.prompt, /本轮请/)
    assert.equal(body.dialogueInput.enableModelThinking, true)
  })
})

test('a model that cannot think ignores a thinking choice', async () => {
  await withGateway(async (recorded) => {
    recorded.length = 0
    for await (const _chunk of adapter().stream({
      provider: 'mcloud',
      model: 'jiutian',
      messages: [userMessage('问题')],
      reasoningEffort: 'high',
    })) { /* drain */ }
    const body = recorded.find((entry) => entry.url.includes('/chat/v2/add'))?.body
    assert.equal(body.dialogueInput.enableModelThinking, false)
  })
})
