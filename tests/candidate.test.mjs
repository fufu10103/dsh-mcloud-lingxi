/**
 * Credential-candidate construction.
 *
 * The two cloud disk front ends mint different Basic prefixes for the same
 * account: the app's embedded AI page uses `mobile:`, the web disk uses `pc:`.
 * A sign-in that guessed one of them failed on the other, so both are offered
 * and the caller keeps whichever verifies.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { credentialCandidatesFromProbe } from '../src/login.js'

const PHONE = '13800138000'
const TOKEN = 'abcdefghijklmnopqrstuvwx'

function prefixesOf(candidates) {
  return candidates.map((candidate) => candidate.prefix).sort()
}

test('both accepted prefixes are offered for one session', () => {
  const candidates = credentialCandidatesFromProbe({
    auth: { token: TOKEN, accountPhone: PHONE },
  })
  assert.deepEqual(prefixesOf(candidates), ['mobile', 'pc'])
})

test('each candidate decodes back to its own prefix', () => {
  const candidates = credentialCandidatesFromProbe({
    auth: { token: TOKEN, accountPhone: PHONE },
  })
  for (const candidate of candidates) {
    const decoded = Buffer.from(candidate.base64, 'base64').toString('utf8')
    assert.equal(decoded, `${candidate.prefix}:${PHONE}:${TOKEN}`)
  }
})

test('a cookie-only session still yields both prefixes', () => {
  const candidates = credentialCandidatesFromProbe({
    cookie: `token=${TOKEN}; phone=${PHONE}`,
  })
  assert.ok(candidates.length >= 2)
  assert.deepEqual(prefixesOf(candidates), ['mobile', 'pc'])
})

test('a token without a phone number yields nothing', () => {
  const candidates = credentialCandidatesFromProbe({ auth: { token: TOKEN } })
  assert.equal(candidates.length, 0)
})

test('a phone without a token yields nothing', () => {
  const candidates = credentialCandidatesFromProbe({ auth: { accountPhone: PHONE } })
  assert.equal(candidates.length, 0)
})

test('a token shorter than sixteen characters is refused', () => {
  const candidates = credentialCandidatesFromProbe({
    auth: { token: 'short', accountPhone: PHONE },
  })
  assert.equal(candidates.length, 0)
})

test('a malformed probe string yields nothing rather than throwing', () => {
  assert.deepEqual(credentialCandidatesFromProbe('not json'), [])
  assert.deepEqual(credentialCandidatesFromProbe(null), [])
})
