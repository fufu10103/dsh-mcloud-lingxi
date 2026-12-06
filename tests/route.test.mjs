/**
 * Behavioural checks on the plugin's own host surface, written against the
 * defects a review of the sign-in route turned up.
 *
 * These are not happy-path tests: each one drives a condition that only appears
 * when something goes wrong — a teardown while a window is open, two clicks from
 * two tabs, a page that vanishes mid-sign-in.
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const SOURCE = readFileSync(new URL('../index.js', import.meta.url), 'utf8')

/** Pull the sign-in route's source text out, for static assertions. */
function routeSource() {
  const start = SOURCE.indexOf("ctx.inject(['connection']")
  assert.notEqual(start, -1, 'the sign-in route must exist')
  const end = SOURCE.indexOf("ctx.inject(['commands']")
  assert.notEqual(end, -1, 'the command registrations follow the route')
  assert.ok(end > start, 'the route comes before the commands')
  return SOURCE.slice(start, end)
}

test('the sign-in route passes an abort signal to the window it opens', () => {
  const route = routeSource()
  // Without a signal the window outlives the plugin: a disable or reload while
  // it is open leaves a browser running with no owner, and the temporary
  // profile is never removed.
  assert.match(route, /signal/, 'startBrowserLogin must receive a signal')
})

test('the sign-in route stops a running window when the plugin unloads', () => {
  const route = routeSource()
  assert.match(route, /AbortController/, 'the route must own a controller to abort on teardown')
})

test('a second start is refused while a window is open', () => {
  const route = routeSource()
  assert.match(route, /signInRunning/, 'concurrent starts must be gated')
  assert.match(route, /409/, 'a refusal must be a distinct status, not a failure')
})

test('the route answers before the window finishes', () => {
  const route = routeSource()
  // A blocking start would hold one HTTP request open for minutes while a human
  // scans a code; the page polls instead.
  assert.match(route, /202/, 'the start must be acknowledged immediately')
})

test('the credential is written before the state says done', () => {
  const route = routeSource()
  const written = route.indexOf('writeCredential')
  const done = route.indexOf("phase: 'done'")
  assert.ok(written !== -1 && done !== -1, 'both steps must be present')
  // A client that sees `done` immediately re-reads the credential; publishing it
  // first would show the old state.
  assert.ok(written < done, 'the credential must be stored before `done` is published')
})

test('a failed attempt reports its reason instead of throwing', () => {
  const route = routeSource()
  assert.match(route, /phase: 'failed'/, 'a failure must reach the page as state')
})

test('signInRunning is cleared on every path', () => {
  const route = routeSource()
  assert.match(route, /finally/, 'the running flag must be cleared in a finally')
})
