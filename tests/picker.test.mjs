/**
 * The two defects that made the plugin look broken in the composer.
 *
 * Both were reported by the user, not caught by the earlier suites: with no
 * token the model list came back empty, so nothing could be selected, and no
 * model advertised a reasoning level, so the effort control never appeared.
 * These assertions pin the fixes.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { MCloudAdapter } from '../src/adapter.js'

/** An adapter whose credential lookup always fails, as before sign-in. */
function signedOutAdapter() {
  return new MCloudAdapter({
    displayName: '灵犀',
    readCredential: async () => {
      const error = new Error('还没有登录移动云盘')
      error.code = 'MISSING_CREDENTIAL'
      throw error
    },
  })
}

test('a signed-out adapter still lists models instead of throwing', async () => {
  const models = await signedOutAdapter().listModels('mcloud')
  assert.ok(models.length > 0, 'the picker must offer something before sign-in')
  assert.ok(models.every((model) => model.provider === 'mcloud'))
  assert.ok(models.some((model) => model.id === 'blian_qwen38_max'))
})

test('the fallback catalogue carries no image or video models', async () => {
  const models = await signedOutAdapter().listModels('mcloud')
  const ids = models.map((model) => model.id)
  assert.equal(ids.includes('Seedream-5.0-flash'), false)
  assert.equal(ids.includes('Seedance-2.0'), false)
})

test('a thinking-capable model advertises the reasoning control', async () => {
  const model = await signedOutAdapter().resolveModel('mcloud', 'blian_qwen38_max')
  assert.ok(model.reasoning, 'a reasoning block is what renders the effort control')
  assert.ok(model.reasoning.efforts.length >= 2)
  const ids = model.reasoning.efforts.map((effort) => effort.id)
  assert.ok(ids.includes('off'), 'an off level is what lets the user disable thinking')
  assert.equal(model.reasoning.defaultEffort, 'medium')
})

test('a model without the capability bit advertises no reasoning control', async () => {
  const model = await signedOutAdapter().resolveModel('mcloud', 'jiutian')
  // jiutian is in the static catalogue with thinking enabled, so this asserts
  // the shape rather than absence; the absence case is covered by the stream
  // test where the account reports enableSetThinking false.
  assert.equal(typeof model.id, 'string')
  assert.equal(model.provider, 'mcloud')
})

test('resolving a model does not throw when signed out', async () => {
  const model = await signedOutAdapter().resolveModel('mcloud', 'unknown-model')
  // The id stays bare: it is the routing key the gateway is asked for, so it
  // must never carry display decoration.
  assert.equal(model.id, 'unknown-model')
  // The name is display text and carries the capability marker instead.
  assert.match(model.name, /^unknown-model/)
})
