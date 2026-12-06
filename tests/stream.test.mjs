/**
 * Behaviour of one whole turn against a fake gateway: tool markers, empty
 * streams, frame errors, and the model-switch queue.
 *
 * Each case runs the real adapter over a local HTTP server, so the assertions
 * cover the code that runs in production rather than a mock of it.
 */

import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'

import { MCloudAdapter } from '../src/adapter.js'
import { forgetAccount } from '../src/account.js'

function userMessage(text, extraBlocks = []) {
  return {
    id: `u-${Math.random()}`,
    role: 'user',
    source: { kind: 'user' },
    content: [{ type: 'text', text }, ...extraBlocks],
  }
}

const MODEL_LIST = [
  { modelCode: 'blian_qwen38_max', description: 'Qwen3.8-Max', maxInputLength: 40000, enableSetThinking: true, defaultMode: 1 },
  { modelCode: 'jiutian', description: '九天大模型', maxInputLength: 9000, enableSetThinking: false },
]

/**
 * Start a gateway whose chat behaviour each test supplies.
 *
 * The account routes are answered the same way every time, because they are
 * not what these tests are about; only `onChat` varies.
 */
async function startGateway({ onChat, recorded = [] }) {
  const server = createServer((request, response) => {
    let raw = ''
    request.on('data', (chunk) => { raw += chunk })
    request.on('end', () => {
      const url = request.url ?? ''
      const body = raw ? JSON.parse(raw) : {}
      recorded.push({ url, body, headers: request.headers })
      if (url.includes('/user/getUser')) {
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ success: true, data: { userDomainId: 'user-1' } }))
        return
      }
      if (url.includes('/agent/config/get')) {
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ success: true, data: { modelList: MODEL_LIST, imageModelInfoList: [], videoModelInfoList: [] } }))
        return
      }
      if (url.includes('/agent/list')) {
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ success: true, data: { agentList: [{ agentId: 'lingxi', modelList: MODEL_LIST }] } }))
        return
      }
      if (url.includes('/chat/config') && !url.includes('/v2/add')) {
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ success: true }))
        return
      }
      onChat({ response, body })
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  const base = `http://127.0.0.1:${port}`
  process.env.MCLOUD_AI_BASE = base
  process.env.MCLOUD_USER_BASE = base
  return {
    base,
    async close() {
      await new Promise((resolve) => server.close(resolve))
      process.env.MCLOUD_AI_BASE = ''
      process.env.MCLOUD_USER_BASE = ''
      forgetAccount('Basic testtoken1234567890')
    },
  }
}

function writeFrames(response, pieces, options = {}) {
  response.writeHead(200, { 'content-type': 'text/event-stream' })
  for (const piece of pieces) {
    const frame = typeof piece === 'string'
      ? { success: true, data: { flowResult: { outContent: piece } } }
      : piece
    response.write(`data: ${JSON.stringify(frame)}\n`)
  }
  response.write(`data: ${JSON.stringify({ success: true, data: { flowResult: { finishReason: 'stop' } } })}\n`)
  response.end()
}

function makeAdapter() {
  return new MCloudAdapter({
    displayName: '灵犀',
    readCredential: async () => ({ authorization: 'Basic testtoken1234567890' }),
  })
}

async function collect(adapter, options) {
  const chunks = []
  for await (const chunk of adapter.stream(options)) chunks.push(chunk)
  return chunks
}

test('a tool-marker answer becomes a tool-call block and ends as tool-calls', async () => {
  const gateway = await startGateway({
    onChat: ({ response }) => writeFrames(response, [
      '我先看看',
      '<tool_call>{"name":"bash","arguments":{"command":"ls"}}</tool_call>',
    ]),
  })
  try {
    const chunks = await collect(makeAdapter(), {
      provider: 'mcloud',
      model: 'blian_qwen38_max',
      messages: [userMessage('列一下目录')],
      tools: [{ name: 'bash', description: '运行命令', parameters: { type: 'object' } }],
    })
    const toolBlock = chunks.find((chunk) => chunk.type === 'block-end' && chunk.block.type === 'tool-call')
    assert.ok(toolBlock, 'a tool-call block should be emitted')
    assert.equal(toolBlock.block.name, 'bash')
    assert.deepEqual(JSON.parse(toolBlock.block.arguments), { command: 'ls' })
    const text = chunks.filter((chunk) => chunk.type === 'text-delta').map((chunk) => chunk.text).join('')
    assert.match(text, /我先看看/)
    assert.doesNotMatch(text, /tool_call/)
    assert.equal(chunks.at(-1).reason.kind, 'tool-calls')
  } finally {
    await gateway.close()
  }
})

test('an empty stream is retried, and a later answer is delivered', async () => {
  let calls = 0
  const gateway = await startGateway({
    onChat: ({ response }) => {
      calls++
      if (calls === 1) writeFrames(response, [])
      else writeFrames(response, ['第二次', '就有内容了'])
    },
  })
  try {
    const chunks = await collect(makeAdapter(), {
      provider: 'mcloud',
      model: 'blian_qwen38_max',
      messages: [userMessage('在吗')],
    })
    const text = chunks.filter((chunk) => chunk.type === 'text-delta').map((chunk) => chunk.text).join('')
    assert.equal(text, '第二次就有内容了')
    assert.equal(chunks.at(-1).reason.kind, 'stop')
    assert.ok(calls >= 2, 'the empty stream should have been retried')
  } finally {
    await gateway.close()
  }
})

test('a failure frame inside HTTP 200 fails the turn', async () => {
  const gateway = await startGateway({
    onChat: ({ response }) => {
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.write(`data: ${JSON.stringify({ success: false, code: '10030301', message: '输入超长' })}\n`)
      response.end()
    },
  })
  try {
    await assert.rejects(
      () => collect(makeAdapter(), {
        provider: 'mcloud',
        model: 'blian_qwen38_max',
        messages: [userMessage('很长的问题')],
      }),
      (error) => {
        assert.match(error.message, /上限|超长/)
        return true
      },
    )
  } finally {
    await gateway.close()
  }
})

test('an auth failure is reported as a sign-in problem, not an upstream fault', async () => {
  const gateway = await startGateway({
    onChat: ({ response }) => {
      response.writeHead(406, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ success: false, code: '01000002', message: '鉴权失败' }))
    },
  })
  try {
    await assert.rejects(
      () => collect(makeAdapter(), {
        provider: 'mcloud',
        model: 'blian_qwen38_max',
        messages: [userMessage('在吗')],
      }),
      (error) => {
        assert.equal(error.code, 'AUTH')
        assert.match(error.message, /登录/)
        return true
      },
    )
  } finally {
    await gateway.close()
  }
})

test('a feature card with no prose fails with an explanation', async () => {
  const gateway = await startGateway({
    onChat: ({ response }) => {
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      response.write(`data: ${JSON.stringify({ success: true, data: { outputCommand: { command: '021' } } })}\n`)
      response.end()
    },
  })
  try {
    const chunks = await collect(makeAdapter(), {
      provider: 'mcloud',
      model: 'blian_qwen38_max',
      messages: [userMessage('把文件传到网盘根目录')],
    })
    const finish = chunks.at(-1)
    assert.equal(finish.reason.kind, 'error')
    assert.match(finish.reason.failure.message, /功能推荐卡片/)
  } finally {
    await gateway.close()
  }
})

test('a rejected tool name is re-asked once instead of being shown as prose', async () => {
  let calls = 0
  const gateway = await startGateway({
    onChat: ({ response }) => {
      calls++
      if (calls === 1) writeFrames(response, ['<tool_call>{"name":"notATool","arguments":{}}</tool_call>'])
      else writeFrames(response, ['好的，我直接回答。'])
    },
  })
  try {
    const chunks = await collect(makeAdapter(), {
      provider: 'mcloud',
      model: 'blian_qwen38_max',
      messages: [userMessage('做点什么')],
      tools: [{ name: 'bash', description: '运行命令', parameters: { type: 'object' } }],
    })
    const text = chunks.filter((chunk) => chunk.type === 'text-delta').map((chunk) => chunk.text).join('')
    assert.match(text, /直接回答/)
    assert.ok(calls >= 2, 'a rejected call should be retried once')
  } finally {
    await gateway.close()
  }
})

test('the current turn goes to dialogue and history to prompt', async () => {
  const recorded = []
  const gateway = await startGateway({
    recorded,
    onChat: ({ response }) => writeFrames(response, ['好']),
  })
  try {
    await collect(makeAdapter(), {
      provider: 'mcloud',
      model: 'blian_qwen38_max',
      system: '你是助手',
      messages: [
        userMessage('第一问'),
        { id: 'a1', role: 'assistant', source: { kind: 'model', provider: 'mcloud', model: 'x' }, content: [{ type: 'text', text: '第一答' }] },
        userMessage('第二问'),
      ],
    })
    const chat = recorded.find((entry) => entry.url.includes('/chat/v2/add'))
    assert.ok(chat, 'a chat request should have been sent')
    assert.match(chat.body.dialogueInput.dialogue, /第二问/)
    assert.doesNotMatch(chat.body.dialogueInput.dialogue, /第一问/)
    assert.match(chat.body.dialogueInput.prompt, /第一问/)
    assert.match(chat.body.dialogueInput.prompt, /你是助手/)
    assert.equal(chat.body.dialogueInput.enableForceNetworkSearch, true)
    assert.equal(chat.body.dialogueInput.enableModelThinking, true)
    assert.equal(chat.headers['x-yun-api-version'], 'v1')
  } finally {
    await gateway.close()
  }
})

test('a model that cannot think receives thinking off', async () => {
  const recorded = []
  const gateway = await startGateway({
    recorded,
    onChat: ({ response }) => writeFrames(response, ['好']),
  })
  try {
    await collect(makeAdapter(), {
      provider: 'mcloud',
      model: 'jiutian',
      messages: [userMessage('在吗')],
    })
    const chat = recorded.find((entry) => entry.url.includes('/chat/v2/add'))
    assert.equal(chat.body.dialogueInput.enableModelThinking, false)
  } finally {
    await gateway.close()
  }
})

test('an unknown model is refused before any chat request', async () => {
  const recorded = []
  const gateway = await startGateway({
    recorded,
    onChat: ({ response }) => writeFrames(response, ['不该到这里']),
  })
  try {
    await assert.rejects(
      () => collect(makeAdapter(), {
        provider: 'mcloud',
        model: 'no-such-model',
        messages: [userMessage('在吗')],
      }),
      (error) => {
        assert.equal(error.code, 'MODEL_UNSUPPORTED')
        return true
      },
    )
    assert.equal(recorded.some((entry) => entry.url.includes('/chat/v2/add')), false)
  } finally {
    await gateway.close()
  }
})

test('the catalogue advertises only switchable chat models', async () => {
  const gateway = await startGateway({ onChat: ({ response }) => writeFrames(response, ['好']) })
  try {
    const models = await makeAdapter().listModels('mcloud')
    assert.equal(models.length, 2)
    assert.equal(models[0].provider, 'mcloud')
    assert.equal(models[1].id, 'jiutian')
    // A per-model character ceiling must not be advertised as a token window.
    assert.equal(models[0].context, undefined)
  } finally {
    await gateway.close()
  }
})
