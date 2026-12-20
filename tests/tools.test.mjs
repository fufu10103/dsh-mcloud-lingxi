import { test } from 'node:test'
import assert from 'node:assert/strict'
import { extractToolCalls, createMarkerSplitter, renderToolManual } from '../src/tools.js'
import { contentToText, buildHistoryText } from '../src/prompt.js'

const globTool = { name: 'glob', description: 'find files', parameters: { type: 'object', properties: { pattern: { type: 'string' } } } }
const webTool = { name: 'web_search', description: 'search', parameters: { type: 'object', properties: { queries: { type: 'array' } } } }

test('历史里的中文叙述式工具调用能被解析成标准调用，且正文不残留', () => {
  const r = extractToolCalls('我先读一下\n【工具调用 name=glob】{"pattern":"**/package.json"}', [globTool])
  assert.equal(r.calls.length, 1)
  assert.equal(r.calls[0].name, 'glob')
  assert.equal(JSON.parse(r.calls[0].arguments).pattern, '**/package.json')
  assert.ok(!r.text.includes('【工具调用'))
})

test('规范 <tool_call> 仍可解析', () => {
  const r = extractToolCalls('<tool_call>{"name":"glob","arguments":{"pattern":"*.ts"}}</tool_call>', [globTool])
  assert.equal(r.calls.length, 1)
  assert.equal(r.text, '')
})

test('多行/嵌套参数的配平', () => {
  const r = extractToolCalls('【工具调用 name=glob】{\n  "pattern": "a{b}c",\n  "opts": {"deep": true}\n}', [globTool])
  assert.equal(r.calls.length, 1)
  const args = JSON.parse(r.calls[0].arguments)
  assert.equal(args.pattern, 'a{b}c')
  assert.equal(args.opts.deep, true)
})

test('流式分片不泄漏半截标记', () => {
  const s = createMarkerSplitter({ enabled: true })
  assert.equal(s.push('前文【工具调用 na'), '前文')
  assert.equal(s.push('前文【工具调用 name=glob】{"pattern":"*"}'), '')
})

test('历史渲染使用规范 <tool_call> 格式', () => {
  const text = contentToText([{ type: 'text', text: '读一下' }, { type: 'tool-call', name: 'glob', arguments: '{"pattern":"*"}' }])
  assert.ok(text.includes('<tool_call>'))
  assert.ok(!text.includes('【工具调用'))
  assert.ok(buildHistoryText([
    { role: 'user', content: [{ type: 'text', text: 'hi' }] },
    { role: 'assistant', content: [{ type: 'tool-call', name: 'glob', arguments: '{"pattern":"*"}' }] },
    { role: 'tool', content: [{ type: 'text', text: 'ok' }] },
    { role: 'user', content: [{ type: 'text', text: '继续' }] },
  ]).includes('<tool_call>'))
})

test('工具手册含禁止叙述式的硬约束', () => {
  assert.match(renderToolManual([globTool]), /严禁把工具调用写成/)
})

test('兼容「工具名: {json}」内联调用写法', () => {
  const r = extractToolCalls('我先看看\nglob: {"pattern":"**/*.png","opts":{"deep":true}}\n就这样', [globTool])
  assert.equal(r.calls.length, 1)
  assert.equal(r.calls[0].name, 'glob')
  const args = JSON.parse(r.calls[0].arguments)
  assert.equal(args.pattern, '**/*.png')
  assert.equal(args.opts.deep, true)
  assert.ok(!r.text.includes('glob:'))
})

test('解析 DeepSeek 原生 DSML 工具标记', () => {
  const dsml = '<|DSML|calls><|DSML|invoke name="web_search"><|DSML|parameter name="arguments" string="false">{"queries":["a","b"]}</|DSML|parameter></|DSML|invoke></|DSML|calls>'
  const r = extractToolCalls(dsml, [webTool])
  assert.equal(r.calls.length, 1)
  assert.equal(r.calls[0].name, 'web_search')
  assert.deepEqual(JSON.parse(r.calls[0].arguments), { queries: ['a', 'b'] })
  assert.ok(!r.text.includes('DSML'))
})

test('解析带空格的 DSML 变体', () => {
  const dsml = '< | | DSML | | calls>< | | DSML | | invoke name="web_search">< | | DSML | | parameter name="arguments" string="false">{"queries":["x"]}</ | | DSML | | parameter></ | | DSML | | invoke></ | | DSML | | calls>'
  const r = extractToolCalls(dsml, [webTool])
  assert.equal(r.calls.length, 1)
  assert.equal(r.calls[0].name, 'web_search')
  assert.deepEqual(JSON.parse(r.calls[0].arguments), { queries: ['x'] })
  assert.ok(!r.text.includes('DSML'))
})

test('splitter releases prose that merely mentions the marker', () => {
  const s = createMarkerSplitter({ enabled: true })
  const prose = '我会用【工具调用】的格式来说明，但这次不调用。'
  assert.equal(s.push(prose) + s.flush(), prose)
})

test('splitter still holds a real marker body', () => {
  const s = createMarkerSplitter({ enabled: true })
  const out = s.push('前文<tool_call>{"name":"x","arguments":{}}') + s.flush()
  assert.equal(out, '前文')
})
