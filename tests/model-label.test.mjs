/**
 * Model names carry their thinking capability.
 *
 * The bit cannot be guessed from a name, and the real account proves it: with
 * this gateway `huoshan_deepseek_v4_1_flash` cannot think while
 * `blian_deepseek_v4_flash` can, both being DeepSeek. A user looking at the
 * picker had no way to tell why one of them offered the effort control. Marking
 * the name answers that where the question is asked.
 *
 * The marker must agree with the control, always: both are derived from
 * `thinkingCapable`, so a model labelled 可思考 necessarily publishes the
 * control, and one labelled 无思考 necessarily does not.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { labelledModelName, thinkingCapable } from '../src/adapter.js'

test('a capable model is marked as able to think', () => {
  assert.equal(labelledModelName({ name: 'Qwen3.8-Max', thinking: true }, 'x'), 'Qwen3.8-Max（可思考）')
})

test('an incapable model is marked as unable to think', () => {
  assert.equal(labelledModelName({ name: '九天大模型', thinking: false }, 'x'), '九天大模型（无思考）')
})

test('a model with no capability field is marked as unable', () => {
  // Consistent with the conservative capability check: unproven is not capable.
  assert.equal(labelledModelName({ name: 'Mystery' }, 'x'), 'Mystery（无思考）')
})

test('the fallback name is used when the catalogue has none', () => {
  assert.equal(labelledModelName({ thinking: true }, 'code-name'), 'code-name（可思考）')
  assert.equal(labelledModelName(undefined, 'code-name'), 'code-name（无思考）')
})

test('an already-marked name is not marked twice', () => {
  // Entries are cached and re-derived; a suffix that accumulated on each pass
  // would grow without bound.
  assert.equal(labelledModelName({ name: 'A（可思考）', thinking: true }, 'x'), 'A（可思考）')
  assert.equal(labelledModelName({ name: 'B（无思考）', thinking: false }, 'x'), 'B（无思考）')
})

test('the marker always agrees with the control', () => {
  const cases = [
    { name: 'a', thinking: true },
    { name: 'b', thinking: false },
    { name: 'c' },
    undefined,
  ]
  for (const entry of cases) {
    const label = labelledModelName(entry, 'fallback')
    const saysCapable = label.includes('可思考') && !label.includes('无思考')
    assert.equal(
      saysCapable,
      thinkingCapable(entry),
      `label "${label}" disagrees with the capability bit`,
    )
  }
})

test('the real account\'s two DeepSeek routes get different markers', () => {
  // Read off the live account: same family, opposite capability. This is the
  // case the marker exists for.
  const flash = labelledModelName({ name: 'DeepSeek-V4.1-Flash', thinking: false }, 'x')
  const other = labelledModelName({ name: 'DeepSeek-V4-Flash', thinking: true }, 'x')
  assert.notEqual(flash, other)
  assert.match(flash, /无思考/)
  assert.match(other, /可思考/)
})
