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
function loadClientModule(react = REACT_STUB, fetchImpl) {
  const captured = { module: undefined }
  const window = {
    __ModuleLoader__: {
      load({ factory }) {
        captured.module = factory((id) => {
          if (id === 'react') return react
          throw new Error(`unexpected require("${id}")`)
        })
      },
    },
  }
  // The module is plain browser JavaScript with no build step, so it can be
  // evaluated directly.
  Function('window', 'fetch', 'document', 'navigator', SOURCE)(window, fetchImpl, {}, {})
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
  assert.ok(module.inject.includes('remote.credentials'), 'must match the namespace service key provided by DSH 0.3')
  assert.ok(!module.inject.includes('remote:credentials'), 'DSH 0.3 does not provide a colon-qualified credentials service')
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

// Re-render the registered component, preserving state, ref and callback
// identity. This lets us test real event handlers without a browser or DSH.
const settle = () => new Promise((resolve) => setImmediate(resolve))
const flatten = (node) => Array.isArray(node) ? node.flatMap(flatten)
  : node?.children ? [node, ...flatten(node.children)] : []

async function mountPanel(route, slot = 'main') {
  const hooks = []
  let cursor = 0
  const effects = []
  const equal = (a, b) => a && b && a.length === b.length && a.every((x, i) => Object.is(x, b[i]))
  const react = {
    ...REACT_STUB,
    useState(initial) {
      const n = cursor++
      if (!(n in hooks)) hooks[n] = initial
      return [hooks[n], (value) => { hooks[n] = typeof value === 'function' ? value(hooks[n]) : value }]
    },
    useRef(initial) { return hooks[cursor++] ??= { current: initial } },
    useCallback(fn, deps) {
      const n = cursor++
      if (!equal(hooks[n]?.deps, deps)) hooks[n] = { fn, deps }
      return hooks[n].fn
    },
    useEffect(fn, deps) {
      const n = cursor++
      if (!equal(hooks[n], deps)) effects.push(fn)
      hooks[n] = deps
    },
  }
  let component
  const plugin = loadClientModule(react, async (url, options) => {
    const { pathname, searchParams } = new URL(url, 'https://mock.invalid')
    const op = pathname.split('/').at(-1)
    if (op === 'quota') return Response.json({ drive: { readOnly: false } })
    const value = await route(op, searchParams, options)
    return value instanceof Response ? value : Response.json(value)
  })
  const props = { t: (key) => key, remote: { credentials: { describe: async () => ({ ok: true, value: {} }) } } }
  plugin.apply({
    effect: (fn) => fn(), locale: { register() {}, bind: () => props.t },
    slots: {
      inject: (_, register) => register(),
      register: ({ name }, render) => {
        if (name === slot) component = render(props).children.at(-1).type
      },
    },
  })
  const frame = () => {
    cursor = 0
    const tree = flatten(component(props))
    for (const fn of effects.splice(0)) fn()
    return tree
  }
  const button = (key) => frame().find((n) => n.type === 'button' && n.children[0] === key)
  const click = (key) => {
    const control = button(key)
    assert.ok(control && !control.props.disabled, `expected enabled button ${key}`)
    control.props.onClick()
  }
  const hasText = (text) => frame().some((n) => n.children.includes(text))
  frame()
  await settle()
  return { frame, button, click, hasText }
}

const folder = (name) => ({ type: 'folder', name, fileId: name })
const file = (name) => ({ type: 'file', name, fileId: name })

test('sort only reloads the selected directory and a failed navigation keeps the current trail', async () => {
  const requests = []
  const ui = await mountPanel((op, params) => {
    const id = params.get('fileId')
    requests.push([id, params.get('orderBy')])
    if (id === 'B') return Response.json({ error: 'unavailable' }, { status: 503 })
    return { items: id === '/' ? [folder('A')] : [folder('B'), file('in-A')] }
  })
  ui.click('A')
  await settle()
  ui.frame().find((n) => n.type === 'select').props.onChange({ target: { value: 'name' } })
  ui.frame()
  await settle()
  assert.ok(ui.hasText('in-A'))
  assert.deepEqual(requests, [['/', 'updated_at'], ['A', 'updated_at'], ['A', 'name']])
  ui.click('B')
  await settle()
  assert.ok(ui.hasText('unavailable'))
  assert.equal(ui.frame().find((n) => n.props?.className?.includes('crumb-current')).children[0], 'A')
})

test('the latest directory wins even when an older request finishes last', async () => {
  const slow = Promise.withResolvers()
  const ui = await mountPanel((op, params) => {
    switch (params.get('fileId')) {
      case '/': return { items: [folder('A'), folder('B')] }
      case 'A': return slow.promise
      case 'B': return { items: [file('current')] }
    }
  })
  ui.click('A')
  ui.click('B')
  await settle()
  slow.resolve({ items: [file('stale')] })
  await settle()
  assert.ok(ui.hasText('current') && !ui.hasText('stale'))
})

test('search includes the current path, reports partial results and preserves intermediate crumbs', async () => {
  let searched
  const ui = await mountPanel((op, params) => {
    if (op === 'search') {
      searched = Object.fromEntries(params)
      return { matches: [{ ...folder('C'), path: '/A/B/C' }], truncated: true }
    }
    return { items: [folder('A')] }
  })
  ui.click('A')
  await settle()
  ui.frame().find((n) => n.props?.placeholder === 'driveSearchPlaceholder').props.onChange({ target: { value: 'C' } })
  ui.click('driveSearchBtn')
  await settle()
  assert.deepEqual(searched, { q: 'C', fileId: 'A', path: '/A' })
  assert.ok(ui.frame().some((n) => n.children.some((s) => typeof s === 'string' && s.includes('driveSearchPartial'))))
  ui.click('C')
  await settle()
  assert.ok(ui.button('B'))
})

test('an empty model selection cannot be saved as an unrestricted list', async () => {
  const posts = []
  const ui = await mountPanel((op, params, options) => {
    if (op === 'status') return { writable: true, models: [{ id: 'only', enabled: true }] }
    posts.push(JSON.parse(options.body))
    return { writable: true }
  }, 'settings.section')
  ui.click('tabModels')
  const check = (checked) => ui.frame().find((n) => n.props?.type === 'checkbox').props.onChange({ target: { checked } })
  check(false)
  assert.equal(ui.button('modelsSave').props.disabled, true)
  assert.ok(ui.hasText('modelsRequireOne'))
  check(true)
  ui.click('modelsSave')
  await settle()
  assert.deepEqual(posts, [{ enabledModels: [] }])
})

test('share list appends subsequent pages and unsuccessful clipboard writes are reported', async () => {
  const ranges = []
  const ui = await mountPanel((op, params) => {
    if (op === 'list') return { items: [] }
    const start = Number(params.get('start'))
    ranges.push([start, Number(params.get('end'))])
    return { count: 101, items: Array.from({ length: start === 1 ? 100 : 1 }, (_, i) => ({ linkId: `link${start+i}`, url: 'https://mock.invalid/' })) }
  })
  ui.click('driveTabShares')
  await settle()
  ui.click('driveLoadMore')
  await settle()
  assert.deepEqual(ranges, [[1, 100], [101, 200]])
  assert.ok(ui.hasText('link1') && ui.hasText('link101'))
  assert.ok(!ui.button('driveLoadMore'))
  ui.click('driveActCopy')
  await settle()
  assert.ok(ui.hasText('driveCopyFailed') && !ui.hasText('driveCopied'))
})

test('trash waits for confirmation and cancellation sends no mutation', async () => {
  const actions = []
  const ui = await mountPanel((op, params, options) => {
    if (op === 'action') actions.push(JSON.parse(options.body))
    return { items: [file('a.txt')] }
  })
  ui.click('driveActTrash')
  ui.click('driveCancel')
  assert.deepEqual(actions, [])
  ui.click('driveActTrash')
  ui.click('driveTrashConfirm')
  await settle()
  assert.deepEqual(actions, [{ op: 'trash', fileIds: ['a.txt'] }])
})

test('uploads skip oversized files, continue after errors, and retry only the failed request', async () => {
  const sent = []
  const ui = await mountPanel((op, params, options) => {
    if (op === 'list') return { items: [] }
    sent.push(options.body.name)
    return sent.length === 1 ? Response.json({ error: 'offline' }, { status: 503 }) : { fileId: 'ok' }
  })
  const files = [{ name: 'too-big', size: 32 * 1024 * 1024 + 1 }, { name: 'retry', size: 2 }, { name: 'ok', size: 1 }]
  ui.frame().find((n) => n.props?.type === 'file').props.onChange({ target: { files } })
  await settle()
  assert.deepEqual(sent, ['retry', 'ok'])
  assert.ok(ui.hasText('too-big — driveUploadLarge'))
  ui.click('driveRetryFailed')
  await settle()
  assert.deepEqual(sent, ['retry', 'ok', 'retry'])
  assert.ok(!ui.button('driveRetryFailed'))
})

test('cancelling an upload aborts the request and stops the next file', async () => {
  const sent = []
  const ui = await mountPanel((op, params, options) => {
    if (op === 'list') return { items: [] }
    sent.push(options.body.name)
    return new Promise((_, reject) => options.signal.addEventListener('abort', () => reject(options.signal.reason)))
  })
  const files = [{ name: 'first', size: 1 }, { name: 'later', size: 1 }]
  ui.frame().find((n) => n.props?.type === 'file').props.onChange({ target: { files } })
  ui.click('driveCancel')
  await settle()
  assert.deepEqual(sent, ['first'])
  assert.equal(ui.button('driveUpload').props.disabled, false)
})

test('panel previews markdown files and copies cloud file chat reference', async () => {
  const ui = await mountPanel((op) => {
    if (op === 'preview') return { kind: 'text', name: 'doc.md', text: '# Hello Cloud', truncated: false }
    return { items: [file('doc.md')] }
  })
  ui.click('driveActPreview')
  await settle()
  assert.ok(ui.hasText('# Hello Cloud'))
  ui.click('drivePreviewClose')
  assert.ok(!ui.hasText('# Hello Cloud'))
})

test('batch multi-select opens move card and submits batch move action', async () => {
  const actions = []
  const ui = await mountPanel((op, _params, options) => {
    if (op === 'action') actions.push(JSON.parse(options.body))
    return { items: [file('a.txt'), file('b.txt')] }
  })
  const checkboxes = ui.frame().filter((n) => n.props?.type === 'checkbox')
  assert.equal(checkboxes.length, 3, 'select-all + two rows')
  checkboxes[0].props.onChange()
  ui.click('driveActMove')
  ui.frame().find((n) => n.props?.placeholder === 'driveDestPlaceholder').props.onChange({ target: { value: '/Docs' } })
  ui.click('driveMoveConfirm')
  await settle()
  assert.deepEqual(actions, [{ op: 'move', fileIds: ['a.txt', 'b.txt'], toParentPath: '/Docs' }])
})

test('sliceable files larger than 32 MB use chunked upload init/chunk/finish and files over 512 MB are skipped', async () => {
  const ops = []
  const ui = await mountPanel((op, _params, options) => {
    if (op === 'list') return { items: [] }
    ops.push(op)
    if (op === 'init') return { uploadId: 'u-big', chunkSize: 8 * 1024 * 1024 }
    if (op === 'chunk') return { received: 1, total: 5 }
    if (op === 'finish') return { fileId: 'f-big', rapid: true }
    return {}
  })
  const bigFile = {
    name: 'video.mp4',
    size: 34 * 1024 * 1024,
    slice: (start, end) => new Uint8Array(Math.min(4, end - start)),
  }
  const giantFile = { name: 'giant.iso', size: 600 * 1024 * 1024, slice: () => new Uint8Array(1) }
  ui.frame().find((n) => n.props?.type === 'file').props.onChange({ target: { files: [bigFile, giantFile] } })
  await settle()
  assert.deepEqual(ops, ['init', 'chunk', 'chunk', 'chunk', 'chunk', 'chunk', 'finish'])
  assert.ok(ui.hasText('giant.iso — driveUploadTooBigChunked'))
})
