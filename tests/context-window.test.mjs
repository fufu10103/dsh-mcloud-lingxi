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

/**
 * The compaction layer's own arithmetic, reproduced so these tests fail when the
 * published window would fail there.
 *
 * Mirrors `resolveCompactSpec` in `dsh-compaction-basic`: pressure is the window
 * minus a completion reservation minus a fixed headroom, and the retained tail
 * must stay under the pressure threshold. A window that breaks any of the three
 * is refused at model-switch time, which reaches the user as "cannot switch".
 *
 * @param contextWindow the adapter-published capacity.
 * @param reserved completion tokens one request reserves.
 * @returns whether the layer would accept this window.
 */
function compactionAccepts(contextWindow, reserved) {
  const HEADROOM = 65_536
  const THRESHOLD_RATIO = 0.8
  const RETAIN_RATIO = 0.16
  const messageBudget = contextWindow - reserved
  if (messageBudget <= 0) return false
  const pressureBudget = messageBudget - HEADROOM
  if (pressureBudget <= 0) return false
  const threshold = Math.floor(Math.min(contextWindow * THRESHOLD_RATIO, pressureBudget))
  const retain = Math.floor(messageBudget * RETAIN_RATIO)
  return retain < threshold
}

test('a known character ceiling becomes a positive token window', () => {
  const window = contextWindowOf({ context: 40_000 })
  assert.ok(window > 0, 'a window must be published')
  assert.ok(window <= 256_000, 'the window must stay under the cap')
})

test('a missing or zero ceiling still yields a usable window', () => {
  // A model whose ceiling the account did not report must remain selectable.
  assert.ok(contextWindowOf({}) > 0)
  assert.ok(contextWindowOf({ context: 0 }) > 0)
  assert.ok(contextWindowOf(undefined) > 0)
})

test('a very small ceiling does not collapse to an unusable window', () => {
  // 九天 reports 9000 characters, which limits the current turn only. A window
  // derived from it would be far below what compaction needs.
  const window = contextWindowOf({ context: 9_000 })
  assert.ok(window >= 96_000, `expected the floor to apply, got ${window}`)
})

test('every published window survives the compaction layer', () => {
  // The regression this pins: a 32000 floor produced a window smaller than the
  // 65536 headroom, so every switch to a small model failed with
  // MODEL_SWITCH_COMPACTION_FAILED.
  for (const reserved of [0, 4_096, 8_192, 16_384]) {
    for (const ceiling of [0, 9_000, 40_000, 128_000, 800_000]) {
      const window = contextWindowOf({ context: ceiling })
      assert.ok(
        compactionAccepts(window, reserved),
        `window ${window} (ceiling ${ceiling}, reserved ${reserved}) would be refused`,
      )
    }
  }
})

test('a very large ceiling is capped', () => {
  const window = contextWindowOf({ context: 800_000 })
  assert.equal(window, 256_000, 'the cap must hold')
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

test('the conversion never over-promises for ceilings above the floor', () => {
  // A character is at most one token for CJK text, so the token window must not
  // exceed the character count it was derived from. The floor is the one
  // deliberate exception: below it a model could not be selected at all.
  for (const ceiling of [192_000, 300_000, 600_000]) {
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
