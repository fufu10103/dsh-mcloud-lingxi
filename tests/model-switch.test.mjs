/**
 * Model switching must actually happen, not just be remembered as tried.
 *
 * The gateway keeps the active model as **account state**: a chat request has no
 * model field at all, so a turn asking for model B only reaches B if the account
 * was switched to B first. A switch call answers `success` even when it did not
 * take, which the upstream notes call out — so the request that matters is the
 * one after it.
 *
 * These tests drive a fake gateway that records every route, and check that a
 * turn for a non-default model issues the switch before the chat.
 */

import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'

import { MCloudAdapter } from '../src/adapter.js'
import { forgetAccount } from '../src/account.js'

const MODELS = [
  { modelCode: 'huoshan_deepseek_v4_1_flash', description: 'DeepSeek-V4.1-Flash', maxInputLength: 40000, enableSetThinking: true, defaultMode: 1 },
  { modelCode: 'blian_qwen38_max', description: 'Qwen3.8-Max', maxInputLength: 800000, enableSetThinking: true },
  { modelCode: 'jiutian', description: '九天大模型', maxInputLength: 9000, enableSetThinking: false },
]

function userMessage(text) {
  return { id: `u-${Math.random()}`, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] }
}

/** A gateway that records every call in order and answers each route. */
async function withGateway(run, { onSwitch } = {}) {
  const calls = []
  const server = createServer((request, response) => {
    let raw = ''
    request.on('data', (chunk) => { raw += chunk })
    request.on('end', () => {
      const url = request.url ?? ''
      const body = raw ? JSON.parse(raw) : {}
      calls.push({ url, body })
      const json = (payload) => {
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(JSON.stringify(payload))
      }
      if (url.includes('/user/getUser')) return json({ success: true, data: { userDomainId: 'u1' } })
      if (url.includes('/agent/config/get')) return json({ success: true, data: { modelList: MODELS, imageModelInfoList: [], videoModelInfoList: [] } })
      if (url.includes('/agent/list')) return json({ success: true, data: { agentList: [{ agentId: 'lingxi', modelList: MODELS }] } })
      // The switch endpoint that actually takes effect. The newer
      // `/chat/config` answers success and does nothing, so its use here
      // would make these tests pass while proving the wrong thing.
      if (url.includes('/chat/config') && !url.includes('/v2/add')) return json(onSwitch ? onSwitch(body) : { success: true })
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.write(`data: ${JSON.stringify({ success: true, data: { flowResult: { outContent: '好', modelType: body?.dialogueInput ? 'huoshan_deepseek_v4_1_flash' : '' } } })}\n`)
      response.end()
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  process.env.MCLOUD_AI_BASE = base
  process.env.MCLOUD_USER_BASE = base
  try {
    await run(calls)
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

async function runTurn(model) {
  const chunks = []
  for await (const chunk of adapter().stream({
    provider: 'mcloud',
    model,
    messages: [userMessage('问题')],
  })) chunks.push(chunk)
  return chunks
}

test('a turn for a non-default model switches the account first', async () => {
  await withGateway(async (calls) => {
    await runTurn('blian_qwen38_max')
    const switchIndex = calls.findIndex((call) => call.url.includes('/chat/config') && !call.url.includes('/v2/add'))
    const chatIndex = calls.findIndex((call) => call.url.includes('/chat/v2/add'))
    assert.notEqual(switchIndex, -1, 'a switch must be issued')
    assert.ok(switchIndex < chatIndex, 'the switch must precede the chat')
    assert.equal(calls[switchIndex].body.modelType, 'blian_qwen38_max')
  })
})

test('two turns for different models switch between them', async () => {
  await withGateway(async (calls) => {
    await runTurn('blian_qwen38_max')
    await runTurn('jiutian')
    const switches = calls.filter((call) => call.url.includes('/chat/config') && !call.url.includes('/v2/add'))
    const codes = switches.map((call) => call.body.modelType)
    assert.ok(codes.includes('blian_qwen38_max'), 'the first model must be selected')
    assert.ok(codes.includes('jiutian'), 'the second model must be selected too')
  })
})

test('a repeated turn for the same model does not switch again', async () => {
  await withGateway(async (calls) => {
    await runTurn('blian_qwen38_max')
    const afterFirst = calls.filter((call) => call.url.includes('/chat/config') && !call.url.includes('/v2/add')).length
    await runTurn('blian_qwen38_max')
    const afterSecond = calls.filter((call) => call.url.includes('/chat/config') && !call.url.includes('/v2/add')).length
    // The account already holds this model, so a second switch would only cost
    // latency and risk a race with a concurrent turn.
    assert.equal(afterSecond, afterFirst, 'a same-model turn must not switch again')
  })
})

test('a model the account does not serve is refused before any switch', async () => {
  await withGateway(async (calls) => {
    await assert.rejects(
      () => runTurn('not-a-real-model'),
      (error) => {
        assert.equal(error.code, 'MODEL_UNSUPPORTED')
        return true
      },
    )
    assert.equal(calls.some((call) => call.url.includes('/chat/config') && !call.url.includes('/v2/add')), false)
    assert.equal(calls.some((call) => call.url.includes('/chat/v2/add')), false)
  })
})

test('every chat turn carries no model field, because the model is account state', async () => {
  await withGateway(async (calls) => {
    await runTurn('blian_qwen38_max')
    const chat = calls.find((call) => call.url.includes('/chat/v2/add'))
    assert.ok(chat, 'a chat request must be sent')
    assert.equal(chat.body.modelType, undefined)
    assert.equal(chat.body.modelType, undefined)
    assert.equal(chat.body.dialogueInput.modelType, undefined)
  })
})
