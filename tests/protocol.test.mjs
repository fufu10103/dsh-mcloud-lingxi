/**
 * Offline checks for the protocol, prompt-split, tool-marker and credential
 * layers. These run with no network and no cloud disk account: a local HTTP
 * server plays the gateway, so the frame shapes under test are the recorded
 * ones rather than a guess.
 *
 * Run with: node --test tests/
 */

import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'

import { normalizeCredential, isExpired, maskPhone } from '../src/credential.js'
import { buildContinuationText, buildDialogueText, buildHistoryText, buildPromptText } from '../src/prompt.js'
import { estimateTokens, parseFrame, readSse } from '../src/protocol.js'
import { createMarkerSplitter, extractToolCalls, renderToolManual } from '../src/tools.js'

function userMessage(text) {
  return { id: 'm1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] }
}

function assistantMessage(text) {
  return {
    id: 'm2',
    role: 'assistant',
    source: { kind: 'model', provider: 'mcloud', model: 'x' },
    content: [{ type: 'text', text }],
  }
}

test('a successful frame reports its increment as text', () => {
  const frame = parseFrame(JSON.stringify({
    success: true,
    data: { flowResult: { outContent: '你好', reasoningContent: '', finishReason: 'stop' } },
  }))
  assert.equal(frame.text, '你好')
  assert.equal(frame.done, true)
  assert.equal(frame.error, '')
})

test('increments accumulate instead of overwriting', () => {
  const frames = ['一', '二', '三'].map((piece) => parseFrame(JSON.stringify({
    success: true,
    data: { flowResult: { outContent: piece } },
  })))
  assert.equal(frames.map((frame) => frame.text).join(''), '一二三')
})

test('a failure inside HTTP 200 is reported as an error', () => {
  const frame = parseFrame(JSON.stringify({ success: false, code: '10030301', message: '输入超长' }))
  assert.equal(frame.code, '10030301')
  assert.equal(frame.error, '输入超长')
})

test('a status word in errorMessage is not an error', () => {
  const frame = parseFrame(JSON.stringify({
    success: true,
    data: { flowResult: { outContent: '正文', errorMessage: '请求成功' } },
  }))
  assert.equal(frame.error, '')
  assert.equal(frame.text, '正文')
})

test('a feature card with no prose is flagged separately from an error', () => {
  const frame = parseFrame(JSON.stringify({
    success: true,
    data: { outputCommand: { command: '021' } },
  }))
  assert.equal(frame.ideaCard, true)
  assert.equal(frame.error, '')
})

test('a stream of split increments is read in order', async () => {
  const body = new ReadableStream({
    start(controller) {
      const encoder = new TextEncoder()
      controller.enqueue(encoder.encode('data: {"success":true,"data":{"flowResult":{"outContent":"半"}}}\n'))
      controller.enqueue(encoder.encode('data: {"success":true,"data":{"flowResult":{"outContent":"句"}}}\n'))
      controller.enqueue(encoder.encode('data: [DONE]\n'))
      controller.close()
    },
  })
  const pieces = []
  for await (const payload of readSse(body)) pieces.push(payload)
  assert.equal(pieces.length, 3)
  const joined = pieces.map((payload) => parseFrame(payload).text ?? '').join('')
  assert.equal(joined, '半句')
})

test('history goes to the prompt slot and the current turn to dialogue', () => {
  const messages = [
    userMessage('第一问'),
    assistantMessage('第一答'),
    userMessage('第二问'),
  ]
  const history = buildHistoryText(messages)
  const dialogue = buildDialogueText(messages)
  assert.match(history, /第一问/)
  assert.match(history, /第一答/)
  assert.doesNotMatch(history, /第二问/)
  assert.match(dialogue, /第二问/)
  assert.doesNotMatch(dialogue, /第一问/)
})

test('an oversized dialogue is trimmed to its budget', () => {
  const messages = [userMessage('啊'.repeat(5000))]
  const dialogue = buildDialogueText(messages, { budget: 500 })
  assert.ok(dialogue.length <= 900, `dialogue should be trimmed, got ${dialogue.length}`)
})

test('a trailing tool result becomes a continuation, not the user turn', () => {
  const messages = [
    userMessage('查一下'),
    assistantMessage('好的'),
    {
      id: 'm3',
      role: 'tool',
      source: { kind: 'tool', callId: 'c1' },
      toolCallId: 'c1',
      content: [{ type: 'text', text: '结果在这里' }],
    },
  ]
  const continuation = buildContinuationText(messages)
  assert.match(continuation, /结果在这里/)
  assert.match(continuation, /请根据上面的工具结果继续/)
  // The user's own turn must not carry the tool hint any more.
  assert.doesNotMatch(buildDialogueText(messages), /请根据上面的工具结果继续/)
})

test('the prompt joins system text, manual and history', () => {
  const prompt = buildPromptText({ systemText: '系统', toolManual: '工具', historyText: '历史', reminderText: '提醒' })
  assert.equal(prompt, '系统\n\n工具\n\n历史\n\n提醒')
})

test('a tool marker is parsed into a standard call', () => {
  const tools = [{ name: 'bash', description: 'run', parameters: { type: 'object' } }]
  const { calls, text } = extractToolCalls('我来执行<tool_call>{"name":"bash","arguments":{"command":"ls"}}</tool_call>', tools)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].name, 'bash')
  assert.deepEqual(JSON.parse(calls[0].arguments), { command: 'ls' })
  assert.equal(text, '我来执行')
})

test('an unknown tool name is rejected rather than dropped', () => {
  const tools = [{ name: 'bash', description: 'run', parameters: { type: 'object' } }]
  const { calls, rejected } = extractToolCalls('<tool_call>{"name":"rm","arguments":{}}</tool_call>', tools)
  assert.equal(calls.length, 0)
  assert.equal(rejected.length, 1)
  assert.match(rejected[0], /rm/)
})

test('arguments that are not a JSON object are rejected', () => {
  const tools = [{ name: 'bash', description: 'run', parameters: { type: 'object' } }]
  const { rejected } = extractToolCalls('<tool_call>{"name":"bash","arguments":"nope"}</tool_call>', tools)
  assert.equal(rejected.length, 1)
})

test('a splitter never emits half a marker', () => {
  const splitter = createMarkerSplitter({ enabled: true })
  const emitted = []
  for (const piece of ['这是', '回答', '<tool', '_call>', '{"name":"bash","arguments":{}}', '</tool_call>']) {
    const delta = splitter.push(splitter.text + piece)
    if (delta) emitted.push(delta)
  }
  const joined = emitted.join('') + splitter.flush()
  assert.doesNotMatch(joined, /<tool/)
  assert.match(joined, /这是回答/)
})

test('a splitter without holding passes text straight through', () => {
  const splitter = createMarkerSplitter({ enabled: false })
  assert.equal(splitter.push('abc'), 'abc')
  assert.equal(splitter.push('abcdef'), 'def')
})

test('the tool manual names every tool and its schema', () => {
  const manual = renderToolManual([{ name: 'bash', description: '运行命令', parameters: { type: 'object' } }])
  assert.match(manual, /bash/)
  assert.match(manual, /参数 schema/)
})

test('a Basic header is normalised to its base64 payload', () => {
  const base64 = Buffer.from('mobile:13800138000:abcdefghijklmnop', 'utf8').toString('base64')
  const result = normalizeCredential(`Basic ${base64}`)
  assert.equal(result.ok, true)
  assert.equal(result.credential.base64, base64)
  assert.equal(result.credential.account, '13800138000')
})

test('a bare base64 payload is accepted, because the Models page forbids spaces', () => {
  const base64 = Buffer.from('mobile:13800138000:abcdefghijklmnop', 'utf8').toString('base64')
  assert.equal(normalizeCredential(base64).ok, true)
})

test('a phone:token triple is accepted', () => {
  const result = normalizeCredential('mobile:13800138000:abcdefghijklmnop')
  assert.equal(result.ok, true)
  assert.equal(result.credential.authorization.startsWith('Basic '), true)
})

test('a bare phone number explains what is missing', () => {
  const result = normalizeCredential('13800138000')
  assert.equal(result.ok, false)
  assert.match(result.message, /缺令牌/)
})

test('an expired stamp is detected, and a live one is not', () => {
  assert.equal(isExpired({ expiresAt: '2000-01-01T00:00:00.000Z' }), true)
  assert.equal(isExpired({ expiresAt: '2999-01-01T00:00:00.000Z' }), false)
  assert.equal(isExpired({}), false)
})

test('a phone number is masked for display', () => {
  assert.equal(maskPhone('13800138000'), '138****8000')
})

test('token estimation counts CJK heavier than latin', () => {
  assert.equal(estimateTokens('一二三四'), 4)
  assert.equal(estimateTokens('abcdefgh'), 2)
})

/** One fake gateway that answers the real frame shape. */
async function withGateway(handler, run) {
  const server = createServer((request, response) => {
    let body = ''
    request.on('data', (chunk) => { body += chunk })
    request.on('end', () => handler({ request, response, body: JSON.parse(body || '{}') }))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  try {
    await run(port)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
}

test('the adapter streams increments as text deltas and finishes', async () => {
  process.env.MCLOUD_AI_BASE = ''
  process.env.MCLOUD_USER_BASE = ''
  await withGateway(
    ({ request, response }) => {
      const url = request.url ?? ''
      if (url.includes('/user/getUser')) {
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ success: true, data: { userDomainId: 'u1' } }))
        return
      }
      if (url.includes('/chat/config') && !url.includes('/v2/add')) {
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ success: true }))
        return
      }
      if (url.includes('/agent/config/get')) {
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ success: true, data: { modelList: [] } }))
        return
      }
      if (url.includes('/agent/list')) {
        response.writeHead(200, { 'content-type': 'application/json' })
        response.end(JSON.stringify({
          success: true,
          data: {
            agentList: [{
              agentId: 'lingxi',
              modelList: [{ modelCode: 'blian_qwen38_max', description: 'Qwen3.8-Max', maxInputLength: 40000, enableSetThinking: true }],
            }],
          },
        }))
        return
      }
      response.writeHead(200, { 'content-type': 'text/event-stream' })
      for (const piece of ['你好', '，我', '在。']) {
        response.write(`data: ${JSON.stringify({ success: true, data: { flowResult: { outContent: piece } } })}\n`)
      }
      response.write(`data: ${JSON.stringify({ success: true, data: { flowResult: { finishReason: 'stop' } } })}\n`)
      response.end()
    },
    async (port) => {
      process.env.MCLOUD_AI_BASE = `http://127.0.0.1:${port}`
      process.env.MCLOUD_USER_BASE = `http://127.0.0.1:${port}`
      const { MCloudAdapter } = await import('../src/adapter.js')
      const adapter = new MCloudAdapter({
        displayName: '灵犀',
        readCredential: async () => ({ authorization: 'Basic abcdefghijklmnopqrst' }),
      })
      const chunks = []
      for await (const chunk of adapter.stream({
        provider: 'mcloud',
        model: 'blian_qwen38_max',
        messages: [userMessage('你好')],
        system: '你是助手',
      })) chunks.push(chunk)

      const text = chunks.filter((chunk) => chunk.type === 'text-delta').map((chunk) => chunk.text).join('')
      assert.equal(text, '你好，我在。')
      const finish = chunks.at(-1)
      assert.equal(finish.type, 'finish')
      assert.equal(finish.reason.kind, 'stop')
      assert.ok(chunks.some((chunk) => chunk.type === 'block-end' && chunk.block.type === 'text'))
      assert.ok(chunks.some((chunk) => chunk.type === 'usage'))
    },
  )
})
