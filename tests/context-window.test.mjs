/**
 * Every model must publish a context window large enough to survive compaction.
 *
 * Two failures in a row proved how easy this is to get wrong, so these tests are
 * built on the compaction layer's real arithmetic rather than on "the number
 * looks reasonable".
 *
 * The first failure: no window at all, so no model could be selected.
 * The second: a window derived from the gateway's per-turn character ceiling,
 * which produced 96000 — under which the pressure threshold is 30464, smaller
 * than a 32405-token conversation that already existed, so compaction had no
 * range to reduce and the switch was refused again.
 *
 * The lesson the tests encode: the window is not a per-turn limit, it is the
 * history budget, and it must clear the headroom plus whatever conversation the
 * user already has.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { contextWindowOf } from '../src/adapter.js'

/** Mirrors the compaction layer: headroom and the pressure fraction. */
const HEADROOM_TOKENS = 65_536
const THRESHOLD_RATIO = 0.8
const RETAIN_RATIO = 0.16

/**
 * The pressure threshold compaction would compute for a published window.
 *
 * @param contextWindow the adapter-published capacity.
 * @param reserved completion tokens one request reserves.
 * @returns the token count above which compaction must reduce context.
 */
function thresholdOf(contextWindow, reserved = 0) {
  const messageBudget = contextWindow - reserved
  if (messageBudget <= 0) return -1
  const pressureBudget = messageBudget - HEADROOM_TOKENS
  if (pressureBudget <= 0) return -1
  return Math.floor(Math.min(contextWindow * THRESHOLD_RATIO, pressureBudget))
}

/** Whether the compaction layer would accept this window at all. */
function compactionAccepts(contextWindow, reserved = 0) {
  const threshold = thresholdOf(contextWindow, reserved)
  if (threshold <= 0) return false
  const messageBudget = contextWindow - reserved
  const retain = Math.floor(messageBudget * RETAIN_RATIO)
  return retain < threshold
}

test('a model with no reported ceiling still gets a usable window', () => {
  // A model the account did not size must remain selectable.
  assert.ok(contextWindowOf({}) > 0)
  assert.ok(contextWindowOf({ context: 0 }) > 0)
  assert.ok(contextWindowOf(undefined) > 0)
})

test('every published window clears the compaction layer', () => {
  for (const reserved of [0, 4_096, 8_192, 16_384, 32_768]) {
    for (const ceiling of [0, 9_000, 40_000, 128_000, 800_000]) {
      const window = contextWindowOf({ context: ceiling })
      assert.ok(
        compactionAccepts(window, reserved),
        `window ${window} (ceiling ${ceiling}, reserved ${reserved}) would be refused`,
      )
    }
  }
})

test('the window leaves room for a conversation that already exists', () => {
  // The exact conversation that failed: 32405 tokens against a 30464 threshold.
  const alreadyHeld = 32_405
  for (const ceiling of [0, 9_000, 40_000, 128_000]) {
    const window = contextWindowOf({ context: ceiling })
    const threshold = thresholdOf(window)
    assert.ok(
      threshold > alreadyHeld,
      `threshold ${threshold} for ceiling ${ceiling} cannot hold ${alreadyHeld} tokens`,
    )
  }
})

test('a small per-turn ceiling does not shrink the history budget', () => {
  // 九天 reports 9000 characters, which limits the current turn only. History
  // travels in the unchecked prompt slot, so the window must not follow it down.
  const small = contextWindowOf({ context: 9_000 })
  const large = contextWindowOf({ context: 400_000 })
  assert.ok(
    small >= 128_000,
    `a 9000-character turn ceiling must not produce a ${small}-token window`,
  )
  assert.ok(large >= small, 'a larger model must never advertise less')
})

test('the window is stable enough to keep a long conversation intact', () => {
  const window = contextWindowOf({})
  const threshold = thresholdOf(window)
  // Compaction should not begin until a genuinely long conversation; anything
  // under 100k tokens of history would fire on ordinary use.
  assert.ok(threshold >= 100_000, `threshold ${threshold} is too eager`)
})

test('resolveModel publishes context for a served model', async () => {
  const { MCloudAdapter } = await import('../src/adapter.js')
  const adapter = new MCloudAdapter({
    displayName: '灵犀',
    readCredential: async () => {
      const error = new Error('no login')
      error.code = 'MISSING_CREDENTIAL'
      throw error
    },
  })
  const model = await adapter.resolveModel('mcloud', 'jiutian')
  assert.ok(model.context, 'a model must publish a context block')
  assert.ok(compactionAccepts(model.context.contextWindow))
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
  // Resolution must not throw for a model the catalogue does not hold.
  const model = await adapter.resolveModel('mcloud', 'some-future-model')
  assert.ok(model.context?.contextWindow > 0)
  assert.ok(compactionAccepts(model.context.contextWindow))
})
