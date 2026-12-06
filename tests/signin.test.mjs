/**
 * Sign-in method selection.
 *
 * The window can open either the phone-number form or a QR code, and which one
 * appears depends on what the site last used rather than on what the caller
 * asked for. The flow therefore accepts a preference, recognises whichever form
 * actually opened, and reports that back — so the result describes what the user
 * did, not what was requested.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { SIGN_IN_METHOD } from '../src/login.js'

test('both sign-in methods are named', () => {
  assert.deepEqual(Object.keys(SIGN_IN_METHOD).sort(), ['phone', 'qr'])
  assert.equal(SIGN_IN_METHOD.phone, 'phone')
  assert.equal(SIGN_IN_METHOD.qr, 'qr')
})

test('the method table is frozen', () => {
  assert.equal(Object.isFrozen(SIGN_IN_METHOD), true)
})
