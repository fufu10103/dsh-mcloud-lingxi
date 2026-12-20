import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildContinuationText,
  buildDialogueText,
  buildHistoryText,
  contentToText,
  currentTurnStartIndex,
  isContinuationTurn,
  stripSystemReminders,
} from '../src/prompt.js'

const image = { type: 'image', attachment: { attachmentId: 'a', mediaType: 'image/png', bytes: 1, width: 1, height: 1 } }

test('stripSystemReminders removes injected spans', () => {
  assert.equal(stripSystemReminders('问题<system-reminder>noise</system-reminder>'), '问题')
  assert.equal(stripSystemReminders('<system-reminder>only</system-reminder>'), '')
})

test('contentToText strips reminders inside text blocks', () => {
  assert.equal(contentToText([{ type: 'text', text: '看这个<system-reminder>x</system-reminder>' }]), '看这个')
})

test('currentTurnStartIndex skips reminder-only user messages', () => {
  const messages = [
    { role: 'user', content: [{ type: 'text', text: '图里是什么？' }, image] },
    { role: 'assistant', content: [{ type: 'text', text: '我看看' }] },
    { role: 'user', content: [{ type: 'text', text: '<system-reminder>fresh env</system-reminder>' }] },
  ]
  assert.equal(currentTurnStartIndex(messages), 0)
})

test('dialogue keeps the real ask and the image, never the reminder', () => {
  const messages = [
    { role: 'user', content: [{ type: 'text', text: '图里是什么？' }, image] },
    { role: 'assistant', content: [{ type: 'text', text: '我看看' }] },
    { role: 'user', content: [{ type: 'text', text: '<system-reminder>fresh env</system-reminder>' }] },
  ]
  const dialogue = buildDialogueText(messages)
  assert.match(dialogue, /图里是什么/)
  assert.match(dialogue, /\[图片\]/)
  assert.ok(!dialogue.includes('system-reminder'))
})

test('history stops before the current user turn', () => {
  const messages = [
    { role: 'user', content: [{ type: 'text', text: '旧问题' }] },
    { role: 'assistant', content: [{ type: 'text', text: '旧回答' }] },
    { role: 'user', content: [{ type: 'text', text: '新问题' }] },
  ]
  const history = buildHistoryText(messages)
  assert.match(history, /旧问题/)
  assert.match(history, /旧回答/)
  assert.ok(!history.includes('新问题'))
})

test('dialogue never folds assistant or tool output into the user turn', () => {
  const messages = [
    { role: 'user', content: [{ type: 'text', text: '他最新的模型是什么' }] },
    { role: 'assistant', content: [{ type: 'text', text: '<tool_call>{"name":"web_search"}</tool_call>' }] },
    { role: 'tool', content: [{ type: 'text', text: '搜索结果' }] },
  ]
  const dialogue = buildDialogueText(messages)
  assert.match(dialogue, /用户：他最新的模型是什么/)
  assert.ok(!dialogue.includes('助手：'))
  assert.ok(!dialogue.includes('工具结果'))
})

test('continuation sends only the new tool result', () => {
  const messages = [
    { role: 'user', content: [{ type: 'text', text: '他最新的模型是什么' }] },
    { role: 'assistant', content: [{ type: 'text', text: '<tool_call>{"name":"web_search"}</tool_call>' }] },
    { role: 'tool', content: [{ type: 'text', text: '搜索结果' }] },
  ]
  assert.equal(isContinuationTurn(messages), true)
  const text = buildContinuationText(messages)
  assert.match(text, /工具结果/)
  assert.match(text, /继续/)
  assert.ok(!text.includes('他最新的模型是什么'))
})