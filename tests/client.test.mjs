/**
 * The settings card's copy must resolve to sentences, never to keys.
 *
 * A regression here is silent in code but glaring on screen: the section
 * rendered `title`, `signedIn`, `tokenLabel` as literal text because the copy
 * was shipped as a bundle locale file instead of being registered with the
 * locale service at run time. These assertions read the client source the same
 * way the browser executes it, then check that every key the card asks for
 * exists in both dictionaries.
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const SOURCE = readFileSync(new URL('../client.js', import.meta.url), 'utf8')

/** The smallest React surface the card uses, enough to call the factory. */
const REACT_STUB = {
  createElement: (type, props, ...children) => ({ type, props, children }),
  Fragment: 'Fragment',
  useState: (initial) => [initial, () => {}],
  useEffect: () => {},
  useCallback: (fn) => fn,
  useRef: (initial) => ({ current: initial }),
}

/** Evaluate the client factory against a stub loader and return its module. */
function loadClientModule() {
  const captured = { module: undefined }
  const window = {
    __ModuleLoader__: {
      load({ factory }) {
        captured.module = factory((id) => {
          if (id === 'react') return REACT_STUB
          throw new Error(`unexpected require("${id}")`)
        })
      },
    },
  }
  // The module is plain browser JavaScript with no build step, so it can be
  // evaluated directly.
  Function('window', SOURCE)(window)
  return captured.module
}

function registerAndRead() {
  const module = loadClientModule()
  const registered = {}
  const ctx = {
    effect(run) {
      const disposer = run()
      return typeof disposer === 'function' ? disposer : () => {}
    },
    locale: {
      register(namespace, copy) {
        registered[namespace] = copy
        return () => {}
      },
      bind(namespace) {
        return (key) => registered[namespace]?.zh?.[key] ?? key
      },
    },
    slots: { inject() {}, register() {} },
    remote: { credentials: {} },
  }
  module.apply(ctx)
  return { module, registered }
}

test('the client module loads without requiring anything', () => {
  const module = loadClientModule()
  assert.equal(typeof module.apply, 'function')
  assert.ok(Array.isArray(module.inject))
  assert.ok(module.inject.includes('remote:credentials'), 'must use DSH 0.4 colon associate service key')
  assert.ok(!module.inject.includes('remote.credentials'), 'must not use deprecated dot associate service key')
})

test('apply registers its copy with the locale service', () => {
  const { registered } = registerAndRead()
  assert.ok(Object.keys(registered).length > 0, 'apply must register a namespace')
  const copy = Object.values(registered)[0]
  assert.ok(copy.zh && copy.en, 'both languages must be present')
})

test('every key the card asks for exists in both languages', () => {
  const { registered } = registerAndRead()
  const copy = Object.values(registered)[0]
  const asked = new Set(
    [...SOURCE.matchAll(/\bt\('([a-zA-Z]+)'\)/g)].map((match) => match[1]),
  )
  assert.ok(asked.size > 10, `expected the card to ask for many keys, saw ${asked.size}`)
  for (const key of asked) {
    assert.ok(copy.zh[key], `zh copy is missing "${key}"`)
    assert.ok(copy.en[key], `en copy is missing "${key}"`)
  }
})

test('no copy value is an empty string', () => {
  const { registered } = registerAndRead()
  const copy = Object.values(registered)[0]
  for (const [language, dictionary] of Object.entries(copy)) {
    for (const [key, value] of Object.entries(dictionary)) {
      assert.ok(typeof value === 'string' && value.trim().length > 0, `${language}.${key} is empty`)
    }
  }
})

test('the copy is not the key table', () => {
  const { registered } = registerAndRead()
  const copy = Object.values(registered)[0]
  // A dictionary whose values equal its keys would render identically to a
  // missing translation, which is exactly the bug this guards.
  for (const dictionary of Object.values(copy)) {
    for (const [key, value] of Object.entries(dictionary)) {
      assert.notEqual(value, key, `"${key}" renders as its own name`)
    }
  }
})

test('the card registers a section and its icon under one id', () => {
  const module = loadClientModule()
  const registrations = []
  const ctx = {
    effect(run) {
      run()
      return () => {}
    },
    locale: { register: () => () => {}, bind: () => (key) => key },
    slots: {
      // `inject` runs its callback to obtain the registration, so the stub must
      // call it or nothing registers at all.
      inject(_slot, register) {
        register()
      },
      register(options, component) {
        registrations.push({ options, component })
        return () => {}
      },
    },
    remote: { credentials: {} },
  }
  module.apply(ctx)
  const bySlot = Object.fromEntries(registrations.map((entry) => [entry.options.name, entry.options]))
  // settings.section + settings.section.icon, 2 composer docks, sidebar.panellist + main.
  assert.equal(registrations.length, 6, 'settings section/icon, two composer docks, and drive panel/sidebar should register')
  assert.equal(bySlot['settings.section'].id, bySlot['settings.section.icon'].id, 'the section and its icon must share one id')
  assert.equal(bySlot['sidebar.panellist'].id, bySlot.main.key, 'the drive sidebar entry id must match the main panel key')
})
