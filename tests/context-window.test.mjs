/**
 * Every model must publish a context window.
 *
 * DSH measures a conversation against a model's capacity before switching to it.
 * A route that reports none cannot be selected at all: the switch fails with
 * `MODEL_SWITCH_COMPACTION_FAILED` and the previous model is kept, which looks
 * exactly like "only the default model works".
 *
 * The gateway's ceiling is characters of the current turn, not tokens of the
 * conversation, so the published number is a conversion with a conservative
 * ratio. These tests pin the properties that make it safe: always present,
 * always positive, never above the cap, and monotonic in the source ceiling.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { contextWindowOf } from '../src/adapter.js'

test('a known character ceiling becomes a positive token window', () => {
  const window = contextWindowOf({ context: 40_000 })
  assert.ok(window > 0, 'a window must be published')
  assert.ok(window <= 200_000, 'the window must stay under the cap')
})

test('a missing or zero ceiling still yields a usable window', () => {
  // A model whose ceiling the account did not report must remain selectable.
  assert.ok(contextWindowOf({}) > 0)
  assert.ok(contextWindowOf({ context: 0 }) > 0)
  assert.ok(contextWindowOf(undefined) > 0)
})

test('a very small ceiling does not collapse to an unusable window', () => {
  // 九天 reports 9000 characters, which limits the current turn only. Publishing
  // 6000 tokens from it would make DSH compact on the first message.
  const window = contextWindowOf({ context: 9_000 })
  assert.ok(window >= 32_000, `expected the floor to apply, got ${window}`)
})

test('a very large ceiling is capped', () => {
  const window = contextWindowOf({ context: 800_000 })
  assert.equal(window, 200_000, 'the cap must hold')
})

test('the window never shrinks as the ceiling grows', () => {
  const ceilings = [0, 9_000, 40_000, 128_000, 400_000, 800_000]
  let previous = 0
  for (const ceiling of ceilings) {
    const window = contextWindowOf({ context: ceiling })
    assert.ok(window >= previous, `window shrank at ceiling ${ceiling}`)
    previous = window
  }
})

test('the conversion never over-promises against the character ceiling', () => {
  // A character is at most one token for CJK text, so the token window must not
  // exceed the character count it was derived from unless the floor applies.
  for (const ceiling of [64_000, 128_000, 300_000]) {
    const window = contextWindowOf({ context: ceiling })
    assert.ok(window <= ceiling, `window ${window} exceeds ceiling ${ceiling}`)
  }
})

test('resolveModel publishes context for a model the account serves', async () => {
  const { MCloudAdapter } = await import('../src/adapter.js')
  const adapter = new MCloudAdapter({
    displayName: '灵犀',
    // Signed out: the static catalogue answers, which is the state a user first
    // sees and the one that must still be selectable.
    readCredential: async () => {
      const error = new Error('no login')
      error.code = 'MISSING_CREDENTIAL'
      throw error
    },
  })
  const model = await adapter.resolveModel('mcloud', 'jiutian')
  assert.ok(model.context, 'a model must publish a context block')
  assert.ok(model.context.contextWindow >= 32_000, 'the window must be usable')
})

test('resolveModel publishes context for an unknown model id', async () => {
  const { MCloudAdapter } = await import('../src/adapter.js')
  const adapter = new MCloudAdapter({
    displayName: '灵犀',
    readCredential: async () => {
      const error = new Error('no login')
      error.code = 'MISSING_CREDENTIAL'
      throw error
    },
  })
  // Resolution must not throw for an id the catalogue does not hold: DSH calls
  // it before it knows whether the account serves the model.
  const model = await adapter.resolveModel('mcloud', 'some-future-model')
  assert.ok(model.context?.contextWindow > 0)
})
