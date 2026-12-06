/**
 * Reasoning control availability.
 *
 * The gateway reports one bit per model, `enableSetThinking`, and that bit alone
 * decides whether a model may be offered the control. A model without it
 * receives `enableModelThinking: false` on every request, so showing the control
 * would be a switch that changes nothing.
 *
 * The test here is the direction of the check, which is the part that is easy to
 * get wrong. A permissive `!== false` treats a missing field as support, so a
 * changed account payload would attach the control to every model — including
 * ones that cannot think. A positive `=== true` hides the control instead, which
 * is visibly wrong and therefore fixable. These tests pin the safe direction.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { thinkingCapable } from '../src/adapter.js'

test('a model the account marked as thinking-capable is offered the control', () => {
  assert.equal(thinkingCapable({ thinking: true }), true)
})

test('a model the account marked as incapable is not offered the control', () => {
  assert.equal(thinkingCapable({ thinking: false }), false)
})

test('a model with no capability field is treated as incapable', () => {
  // Treating absence as support would attach a dead control to every model.
  assert.equal(thinkingCapable({}), false)
  assert.equal(thinkingCapable({ thinking: undefined }), false)
})

test('an unknown model is treated as incapable', () => {
  assert.equal(thinkingCapable(undefined), false)
  assert.equal(thinkingCapable(null), false)
})

test('only an explicit true counts, not a truthy value', () => {
  // 'false', 1 and a non-empty string are all truthy but none is the account's
  // assertion that this model can think.
  assert.equal(thinkingCapable({ thinking: 'true' }), false)
  assert.equal(thinkingCapable({ thinking: 1 }), false)
})
