/**
 * What `apply()` registers, checked against a minimal fake context.
 *
 * The Models page finds a provider through two things only: the route the
 * adapter registered, and the configurable-provider directory entry that names
 * the settings namespace whose key field writes the token. Both are asserted
 * here, because a provider that registers one but not the other is invisible on
 * that page even though the plugin is active.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { apply, Config, CREDENTIAL_REF, credentialReferenceOf, providerId } from '../index.js'

/** A context that records registrations and resolves the services this plugin reads. */
function fakeContext({ config = {}, credentials, attachments } = {}) {
  const record = { adapters: [], directories: [], commands: [], tools: [], effects: 0, injections: [] }
  const services = {
    credentials: credentials ?? {
      resolve: async () => ({ value: '', source: 'test' }),
      set: async () => {},
    },
    attachments,
  }
  const ctx = {
    fiber: { entry: { options: { id: 'mcloud-lingxi' } } },
    llm: {
      registerAdapter(providers, adapter) {
        record.adapters.push({ providers, adapter })
        return () => {}
      },
      registerConfigurableProviders(entries) {
        record.directories.push(...entries)
        return () => {}
      },
    },
    commands: {
      register(definition) {
        record.commands.push(definition)
        return () => {}
      },
    },
    tools: {
      register(definition) {
        record.tools.push(definition)
        return () => {
          const idx = record.tools.indexOf(definition)
          if (idx >= 0) record.tools.splice(idx, 1)
        }
      },
    },
    get(serviceName) {
      return services[serviceName]
    },
    effect(run) {
      record.effects += 1
      const disposer = run()
      assert.equal(typeof disposer, 'function', 'an effect must return its disposer')
      return disposer
    },
    inject(dependencies, run) {
      record.injections.push(dependencies)
      run(this)
    },
  }
  return { ctx, record, services }
}

test('apply registers exactly one provider route', () => {
  const { ctx, record } = fakeContext()
  apply(ctx, { displayName: '移动云盘灵犀', allowBrowserLogin: true, account: { apiKeyEnv: '' } })
  assert.equal(record.adapters.length, 1)
  assert.deepEqual(record.adapters[0].providers, [providerId])
  assert.equal(record.adapters[0].adapter.providerInfo(providerId).name, '移动云盘灵犀')
})

test('apply joins the configurable-provider directory with the namespace the Models page looks up', () => {
  const { ctx, record } = fakeContext()
  apply(ctx, { displayName: '移动云盘灵犀', allowBrowserLogin: true, account: { apiKeyEnv: '' } })
  assert.equal(record.directories.length, 1)
  const entry = record.directories[0]
  assert.equal(entry.provider, providerId)
  assert.equal(entry.displayName, '移动云盘灵犀')
  // The namespace must be this plugin's own loader entry id, or the page finds
  // no schema to render the key field from.
  assert.equal(entry.settingsNs, 'mcloud-lingxi')
  assert.deepEqual(entry.settingsPath, ['account'])
})

test('apply registers all slash commands', () => {
  const { ctx, record } = fakeContext()
  apply(ctx, { displayName: '移动云盘灵犀', allowBrowserLogin: true, account: { apiKeyEnv: '' } })
  const names = record.commands.map((command) => command.name).sort()
  assert.deepEqual(names, ['mcloud', 'mcloud-login', 'mcloud-ls'])
  for (const command of record.commands) {
    assert.equal(typeof command.handler, 'function')
    assert.ok(command.description.length > 0)
  }
})

test('apply registers the five cloud drive tools when enabled', () => {
  const { ctx, record } = fakeContext()
  apply(ctx, { displayName: '移动云盘灵犀', allowBrowserLogin: true, enableDriveTools: true, account: { apiKeyEnv: '' } })
  const names = record.tools.map((tool) => tool.name).sort()
  assert.deepEqual(names, [
    'mcloud_drive_browse',
    'mcloud_drive_manage',
    'mcloud_drive_read',
    'mcloud_drive_share',
    'mcloud_drive_upload',
  ])
})

test('apply skips cloud drive tools when disabled in config', () => {
  const { ctx, record } = fakeContext()
  apply(ctx, { displayName: '移动云盘灵犀', allowBrowserLogin: true, enableDriveTools: false, account: { apiKeyEnv: '' } })
  assert.equal(record.tools.length, 0)
})

test('the credential reference defaults to the name the Models page derives', () => {
  // The page derives `<ROUTE>_API_KEY` for a route with no apiKeyEnv, and that
  // is exactly the reference the adapter must read or a typed key never lands.
  assert.equal(credentialReferenceOf({ account: { apiKeyEnv: '' } }), 'MCLOUD_API_KEY')
  assert.equal(CREDENTIAL_REF, 'MCLOUD_API_KEY')
})

test('a configured reference overrides the default', () => {
  assert.equal(credentialReferenceOf({ account: { apiKeyEnv: 'MY_MCLOUD_TOKEN' } }), 'MY_MCLOUD_TOKEN')
})

test('the config schema accepts an empty config and keeps the defaults', () => {
  const parsed = new Config({})
  assert.equal(parsed.displayName, '移动云盘灵犀')
  assert.equal(parsed.allowBrowserLogin, true)
})

test('the status command reports a missing login instead of throwing', async () => {
  const { ctx, record } = fakeContext({
    credentials: { resolve: async () => undefined, set: async () => {} },
  })
  apply(ctx, { displayName: '移动云盘灵犀', allowBrowserLogin: true, account: { apiKeyEnv: '' } })
  const status = record.commands.find((command) => command.name === 'mcloud')
  const result = await status.handler({ signal: new AbortController().signal })
  assert.equal(result.kind, 'error')
  assert.match(result.text, /还没有登录/)
})

test('the sign-in command refuses when browser login is disabled', async () => {
  const { ctx, record } = fakeContext()
  apply(ctx, { displayName: '移动云盘灵犀', allowBrowserLogin: false, account: { apiKeyEnv: '' } })
  const login = record.commands.find((command) => command.name === 'mcloud-login')
  const result = await login.handler({ signal: new AbortController().signal })
  assert.equal(result.kind, 'error')
  assert.match(result.text, /关掉了浏览器登录/)
})

test('the adapter reads the token the credential reference holds', async () => {
  let resolved = ''
  const { ctx, record } = fakeContext({
    credentials: {
      resolve: async () => (resolved ? { value: resolved, source: 'stored' } : undefined),
      set: async (reference, value) => { resolved = value },
    },
  })
  apply(ctx, { displayName: '移动云盘灵犀', allowBrowserLogin: true, account: { apiKeyEnv: '' } })
  const adapter = record.adapters[0].adapter

  await assert.rejects(
    () => adapter.readCredential(),
    (error) => {
      assert.equal(error.code, 'MISSING_CREDENTIAL')
      return true
    },
  )

  const base64 = Buffer.from('mobile:13800138000:abcdefghijklmnop', 'utf8').toString('base64')
  resolved = base64
  const credential = await adapter.readCredential()
  assert.equal(credential.authorization, `Basic ${base64}`)
})
