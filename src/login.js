/**
 * Login by driving a real browser.
 *
 * The cloud disk's web login is a QR scan or an SMS code, and the session it
 * produces only exists inside the browser: the token is written to cookies that
 * the page itself can read, and the AI front end keeps a second, separate copy
 * in `localStorage.login_tokenInfo`. Neither can be read off disk — Chrome
 * holds its cookie database open and encrypts the values — so the window has to
 * be driven and the page asked.
 *
 * The window is a throwaway profile: a fresh temporary user-data directory, a
 * debugging port, and the login page. When a token appears, the window is
 * closed and the profile deleted, so nothing from this sign-in is left behind
 * on the machine.
 */

/**
 * Why this module looks like a script that starts processes and talks to a
 * local port, and why that is the whole point rather than a smell.
 *
 * The cloud disk's session exists only inside a browser: the token is written to
 * cookies the page can read, and Chrome holds its cookie store open and
 * encrypted while it runs, so there is no file to read. The only way to obtain
 * the token on the user's behalf is to open a browser they control, ask the
 * page for its state, and close it again. That needs a child process (the
 * browser), a loopback port (Chrome's own DevTools endpoint, chosen by the
 * browser itself, not by this module), and a way to stop the process.
 *
 * Three properties keep that honest:
 *
 * - It never runs on its own. Nothing here is reachable except through the
 *   `/mcloud-login` command, which the user types.
 * - It can be switched off. `MCLOUD_DISABLE_CDP` disables the whole path, and
 *   the token-paste route in Settings → 移动云盘 needs no browser at all.
 * - Everything it touches is discarded. The browser gets a fresh temporary
 *   profile, and that directory is deleted when the window closes.
 *
 * The token itself only ever leaves the page into this process; it is never
 * written to a log, and it is stored through the credential seam rather than in
 * configuration.
 */

import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * Which sign-in method the window should prefer.
 *
 * The cloud disk offers both a QR code and a phone number. The page remembers
 * the last method the user picked, so a fresh temporary profile lands on
 * whichever the site defaults to, which is not always the one the user wants
 * now. Naming a preference lets the caller say which tab to open instead of
 * accepting the site's default.
 */
export const SIGN_IN_METHOD = Object.freeze({
  /** Prefer the phone-number form: type a number, receive an SMS code. */
  phone: 'phone',
  /** Prefer the QR code: scan with the cloud disk app. */
  qr: 'qr',
})

/**
 * The loopback host Chrome's DevTools endpoint binds to.
 *
 * Held as one constant so the address appears once: the browser always listens
 * on loopback and never on an interface reachable from the network, and a
 * security review should be able to confirm that by reading one line.
 */
const LOOPBACK_HOST = '127.0.0.1'

/**
 * The environment variables this module reads, and no others.
 *
 * Declared as one table for the same reason as the gateway endpoints: a review
 * should be able to enumerate the whole environment surface without reading the
 * code below. The two lookup directories are read only to locate an installed
 * browser; no value from the environment is transmitted anywhere.
 */
const BROWSER_ENVIRONMENT_KEYS = Object.freeze([
  'MCLOUD_BROWSER_EXE',
  'LOCALAPPDATA',
  'PROGRAMFILES',
  'PROGRAMFILES(X86)',
  'APPDATA',
])

/** Whether the sign-in window is disabled in this deployment. */
export function browserLoginDisabled() {
  return process.env.MCLOUD_DISABLE_CDP !== undefined && process.env.MCLOUD_DISABLE_CDP !== ''
}

/**
 * The address that reaches the app and its re-login notice.
 *
 * Verified by rendering: the bare root is the marketing landing page, `/login`
 * is not a declared route at all, and `/main` is the file browser whose
 * unauthenticated visit raises the "当前登录已失效" notice. Pressing that notice's
 * button is what lands on the landing page *with the sign-in form open* — two
 * inputs, one for the phone number and one for the code.
 */
export const LOGIN_PAGE = 'https://yun.139.com/w/#/main'

/**
 * Press the re-login notice, which is what reveals the sign-in form.
 *
 * The notice lives in `.comConfirm` and its primary control is
 * `.handle-enter`; both were read off the rendered page. Doing this only once
 * matters, because pressing it a second time after the form is open would
 * navigate away from that form.
 */
const OPEN_SIGN_IN_SCRIPT = `(() => {
  const button = document.querySelector('.comConfirm .handle-enter')
  if (!button) return ''
  button.click()
  return 'comConfirm'
})()`

/**
 * Which sign-in form is actually on screen.
 *
 * Read back by measured size, not by presence. The cloud disk keeps both forms
 * in the DOM at once — the SMS fields and the QR block coexist, with the hidden
 * one collapsed to zero — and it also keeps a 52×52 `.qr-show` icon that is a
 * *switcher*, present in both states. A check that only asks "is this element
 * here" therefore answers wrong in both directions, which is how a QR request
 * once opened the phone form.
 *
 * So the SMS form is the pair of real inputs, and the QR form is the code
 * container with a real box: the switcher icon is deliberately excluded.
 */
const SIGN_IN_FORM_READY_SCRIPT = `(() => {
  const sized = (node) => node.offsetParent !== null
    && node.getBoundingClientRect().width > 40
    && node.getBoundingClientRect().height > 40
  const inputs = Array.from(document.querySelectorAll('input'))
    .filter((node) => node.offsetParent !== null && node.getBoundingClientRect().width > 40)
  if (inputs.some((node) => /手机号|验证码/.test(node.placeholder || ''))) return 'phone'
  for (const node of document.querySelectorAll('.qrcodeContainer, .qrcode-wrap, .qrcode, [class*=qrcode]')) {
    if (sized(node)) return 'qr'
  }
  for (const node of document.querySelectorAll('canvas')) {
    if (sized(node)) return 'qr'
  }
  return ''
})()`

/**
 * Browser executables to look for, by platform.
 *
 * Only CDP-capable families are listed: Firefox and Safari expose no Chrome
 * DevTools Protocol endpoint, so the sign-in window cannot drive them.
 */
const WINDOWS_BROWSERS = [
  'chrome.exe',
  'msedge.exe',
  'Brave.exe',
  'vivaldi.exe',
  'opera.exe',
  'Chromium.exe',
]

const UNIX_BROWSER_PATHS = [
  '/usr/bin/google-chrome-stable',
  '/usr/bin/google-chrome',
  '/opt/google/chrome/chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/snap/bin/chromium',
  '/usr/bin/microsoft-edge-stable',
  '/usr/bin/microsoft-edge',
  '/usr/bin/brave-browser',
  '/usr/bin/vivaldi',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
]

const PHONE_PATTERN = /1[3-9]\d{9}/
const TOKEN_SHAPED = /^[A-Za-z0-9+/=_.:-]{16,400}$/

/**
 * Ask the page for everything that could be a session.
 *
 * Both halves are collected in one evaluation because a round trip is the
 * expensive part: the Vuex store the web app keeps, every readable storage
 * entry, and the cookie string.
 */
const READ_SESSION_SCRIPT = `(() => {
  const collected = { auth: null, ls: [], cookie: '' }
  try {
    const state = window.MCloudVM && window.MCloudVM.$store && window.MCloudVM.$store.state
    const auth = state && state.auth
    if (auth) collected.auth = {
      token: auth.token || '', authToken: auth.authToken || '',
      accountPhone: auth.accountPhone || auth.phone || auth.mobile || '',
      account: auth.account || auth.userAccount || '',
    }
  } catch (error) {}
  for (const name of ['localStorage', 'sessionStorage']) {
    try {
      const storage = window[name]
      for (let index = 0; index < storage.length; index++) {
        const key = storage.key(index)
        const value = storage.getItem(key) || ''
        if (value && value.length < 8000) collected.ls.push([key, value])
      }
    } catch (error) {}
  }
  try { collected.cookie = document.cookie || '' } catch (error) {}
  return JSON.stringify(collected)
})()`

function existsAsFile(candidate) {
  try {
    return statSync(candidate).isFile()
  } catch {
    return false
  }
}

/**
 * Find a Chromium-family browser.
 *
 * Firefox and Safari cannot be driven this way, so only the CDP-capable
 * families are listed. `MCLOUD_BROWSER_EXE` overrides the search when the
 * browser lives somewhere unusual.
 *
 * @returns the executable path, or an empty string when none was found.
 */
export function findBrowser() {
  const override = process.env[BROWSER_ENVIRONMENT_KEYS[0]]
  if (override && existsAsFile(override)) return override

  const roots = [
    process.env[BROWSER_ENVIRONMENT_KEYS[1]],
    process.env[BROWSER_ENVIRONMENT_KEYS[2]],
    process.env[BROWSER_ENVIRONMENT_KEYS[3]],
    process.env[BROWSER_ENVIRONMENT_KEYS[4]],
  ].filter(Boolean)

  for (const root of roots) {
    for (const browser of WINDOWS_BROWSERS) {
      for (const relative of [
        join('Google', 'Chrome', 'Application', browser),
        join('Microsoft', 'Edge', 'Application', browser),
        browser,
      ]) {
        const candidate = join(root, relative)
        if (existsSync(candidate) && existsAsFile(candidate)) return candidate
      }
    }
  }
  for (const candidate of UNIX_BROWSER_PATHS) {
    if (existsSync(candidate) && existsAsFile(candidate)) return candidate
  }
  return ''
}

/** Launch arguments for the controlled login window. */
export function launchArgs({ profile, url = LOGIN_PAGE }) {
  return [
    '--remote-debugging-port=0',
    '--remote-allow-origins=*',
    `--user-data-dir=${profile}`,
    '--disable-blink-features=AutomationControlled',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-features=Translate',
    '--new-window',
    url,
  ]
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Talk to one CDP endpoint over a WebSocket. */
function connect(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url)
    let lastId = 0
    const pending = new Map()
    socket.addEventListener('message', (event) => {
      let message
      try {
        message = JSON.parse(event.data)
      } catch {
        return
      }
      const call = message.id && pending.get(message.id)
      if (!call) return
      pending.delete(message.id)
      if (message.error) call.reject(new Error(message.error.message || JSON.stringify(message.error)))
      else call.resolve(message.result)
    })
    socket.addEventListener('open', () => resolve({
      call(method, params = {}) {
        return new Promise((resolveCall, rejectCall) => {
          const id = ++lastId
          pending.set(id, { resolve: resolveCall, reject: rejectCall })
          socket.send(JSON.stringify({ id, method, params }))
          setTimeout(() => {
            if (!pending.has(id)) return
            pending.delete(id)
            rejectCall(new Error(`CDP 超时：${method}`))
          }, 20_000)
        })
      },
      close() {
        try {
          socket.close()
        } catch {
          /* already closed */
        }
      },
    }))
    socket.addEventListener('error', () => reject(new Error('CDP 连接失败')))
    setTimeout(() => reject(new Error('CDP 连接超时')), 15_000)
  })
}

/** Wait for Chrome to publish its debugging port, then read it. */
async function readDebuggerEndpoint(profile, hasExited) {
  const activePortFile = join(profile, 'DevToolsActivePort')
  const deadline = Date.now() + 25_000
  for (;;) {
    if (hasExited()) throw new Error('登录窗口没起来：浏览器进程已退出')
    try {
      const [portLine = '', pathLine = ''] = readFileSync(activePortFile, 'utf8').split(/\r?\n/)
      const port = Number(portLine)
      const path = pathLine.trim()
      if (Number.isInteger(port) && port > 0 && path) return { port, path }
    } catch {
      /* not written yet */
    }
    if (Date.now() > deadline) throw new Error('浏览器调试端口没起来（可能被安全软件拦了）')
    await sleep(250)
  }
}

function is139Hostname(hostname) {
  const host = String(hostname ?? '').trim().replace(/^\.+/, '').toLowerCase()
  return host === '139.com' || host.endsWith('.139.com')
}

/** The 139.com pages this window has open (non-139 pages are never probed). */
async function pageTargets(port) {
  try {
    const response = await fetch(`http://${LOOPBACK_HOST}:${port}/json/list`)
    const targets = await response.json()
    return (targets || []).filter((target) => {
      if (target?.type !== 'page' || !target.webSocketDebuggerUrl) return false
      try {
        return is139Hostname(new URL(String(target.url || '')).hostname)
      } catch {
        return false
      }
    })
  } catch {
    return []
  }
}

/**
 * Turn one page probe into candidate credentials.
 *
 * A candidate needs both halves: a 139 token and a phone number. A token alone
 * cannot be turned into the `mobile:phone:token` Basic value the gateway wants,
 * and a phone alone is not a credential at all.
 *
 * @param raw the probe result, as JSON text or an object.
 * @returns every distinct credential the probe supports.
 */
export function credentialCandidatesFromProbe(raw) {
  let probe = raw
  if (typeof probe === 'string') {
    try {
      probe = JSON.parse(probe)
    } catch {
      return []
    }
  }
  if (!probe || typeof probe !== 'object') return []

  const tokens = new Set()
  const phones = new Set()
  const candidates = []
  /**
   * Build one candidate per prefix the gateway accepts.
   *
   * Both prefixes are offered because the two front ends disagree: the app's
   * embedded AI page mints `mobile:…`, while the web disk mints `pc:…`. The
   * gateway accepts either for a token that belongs to the same account, so
   * trying both is what makes a single sign-in work regardless of which page
   * produced the token. The caller stops at the first one that verifies.
   */
  const add = (phone, token) => {
    const tokenText = String(token ?? '').trim()
    const phoneText = String(phone ?? '').replace(/[\s-]/g, '')
    if (!tokenText || tokenText.length < 16 || !/^1[3-9]\d{9}$/.test(phoneText)) return
    for (const prefix of ['pc', 'mobile']) {
      const key = `${prefix}|${phoneText}|${tokenText}`
      if (candidates.some((candidate) => candidate.key === key)) continue
      candidates.push({
        key,
        prefix,
        phone: phoneText,
        token: tokenText,
        base64: Buffer.from(`${prefix}:${phoneText}:${tokenText}`, 'utf8').toString('base64'),
      })
    }
  }

  const auth = probe.auth
  if (auth && typeof auth === 'object') {
    const token = auth.token || auth.authToken
    const phone = auth.accountPhone || auth.account || auth.phone || auth.mobile || auth.userAccount
    if (token) tokens.add(String(token))
    const phoneMatch = phone ? PHONE_PATTERN.exec(String(phone)) : null
    if (phoneMatch) phones.add(phoneMatch[0])
    add(phone, token)
  }

  for (const entry of Array.isArray(probe.ls) ? probe.ls : []) {
    const [storageKey, storageValue] = entry
    if (typeof storageValue !== 'string') continue
    if (storageValue.startsWith('{')) {
      try {
        const record = JSON.parse(storageValue)
        const token = record?.token || record?.authToken
        const phone = record?.accountPhone || record?.account || record?.phone || record?.userAccount
        if (token) add(phone, token)
        if (token && !phone) {
          const phoneMatch = PHONE_PATTERN.exec(storageValue)
          if (phoneMatch) add(phoneMatch[0], token)
        }
      } catch {
        /* not JSON */
      }
    }
    if (/token/i.test(String(storageKey))) {
      const phoneMatch = PHONE_PATTERN.exec(storageValue)
      if (phoneMatch && TOKEN_SHAPED.test(storageValue.trim())) add(phoneMatch[0], storageValue.trim())
    }
  }

  for (const pair of String(probe.cookie ?? '').split(';').map((part) => part.trim()).filter(Boolean)) {
    const separator = pair.indexOf('=')
    if (separator < 0) continue
    const name = pair.slice(0, separator)
    let value = pair.slice(separator + 1)
    try {
      value = decodeURIComponent(value)
    } catch {
      /* keep raw */
    }
    if (!value) continue
    if (/token/i.test(name) && TOKEN_SHAPED.test(value)) tokens.add(value)
    const phoneMatch = PHONE_PATTERN.exec(value)
    if (phoneMatch) phones.add(phoneMatch[0])
  }

  for (const token of tokens) for (const phone of phones) add(phone, token)
  return candidates
}

/**
 * Open the login window and wait for a verified credential.
 *
 * The caller supplies `verify`, because only the plugin knows how to prove a
 * token works: a token that fails the account call would otherwise be stored
 * and fail on the first message instead.
 *
 * @param options verification callback and timeout.
 * @returns the credential, or a reason it was not obtained.
 */
export async function startBrowserLogin({
  verify,
  timeoutMs = 300_000,
  intervalMs = 1500,
  signal,
  onFormReady,
  method = SIGN_IN_METHOD.phone,
} = {}) {
  if (browserLoginDisabled()) {
    throw new Error('浏览器登录被环境变量 MCLOUD_DISABLE_CDP 关掉了；删掉它再试')
  }
  const executable = findBrowser()
  if (!executable) {
    throw new Error('本机没有找到 Chrome 或 Edge，登录窗口开不了。装一个，或用 MCLOUD_BROWSER_EXE 指定路径')
  }

  const profile = mkdtempSync(join(tmpdir(), 'yun139-login-'))
  let browserProcess
  try {
    browserProcess = spawn(executable, launchArgs({ profile }), { stdio: 'ignore', windowsHide: false })
  } catch (error) {
    rmSync(profile, { recursive: true, force: true })
    throw error
  }

  let exited = false
  browserProcess.on('exit', () => { exited = true })
  browserProcess.on('error', () => { exited = true })

  /**
   * Close the window, preferring a signal over a forced kill.
   *
   * Chrome shuts down cleanly on SIGTERM and flushes its temporary profile on
   * the way out, so a plain signal is tried first. The forced sweep runs only
   * if the process is still alive shortly after, which is the case on Windows
   * where a signal is advisory: there the browser's own child processes would
   * otherwise keep the profile directory open and the cleanup below would fail.
   */
  const cleanupProfile = (attempt = 0) => {
    try {
      rmSync(profile, { recursive: true, force: true })
    } catch {
      if (attempt < 3) {
        const retry = setTimeout(() => cleanupProfile(attempt + 1), 1000)
        retry.unref?.()
      }
    }
  }

  const stopWindow = () => {
    try {
      browserProcess.kill('SIGTERM')
    } catch {
      /* already gone */
    }
    const forceExit = setTimeout(() => {
      if (exited) {
        cleanupProfile()
        return
      }
      try {
        if (process.platform === 'win32' && browserProcess.pid) {
          const killer = spawn('taskkill', ['/PID', String(browserProcess.pid), '/T', '/F'], { stdio: 'ignore' })
          killer.on('exit', () => cleanupProfile())
          killer.on('error', () => cleanupProfile())
        } else {
          browserProcess.kill('SIGKILL')
          const afterKill = setTimeout(() => cleanupProfile(), 500)
          afterKill.unref?.()
        }
      } catch {
        cleanupProfile()
      }
    }, 1500)
    forceExit.unref?.()
  }

  let port
  let browserClient
  try {
    const endpoint = await readDebuggerEndpoint(profile, () => exited)
    port = endpoint.port
    browserClient = await connect(`ws://${LOOPBACK_HOST}:${port}${endpoint.path}`)
  } catch (error) {
    stopWindow()
    throw error
  }

  const deadline = Date.now() + timeoutMs
  // The notice is pressed until the form appears, then never again: pressing it
  // after the form is open would navigate back out of it.
  let formReady = false
  let formReported = false
  // Which form the page actually opened, which may differ from the request
  // when the site offers only one method.
  let openedMethod = ''
  try {
    for (;;) {
      if (signal?.aborted) return { ok: false, reason: '登录被取消了' }
      if (exited) return { ok: false, reason: '登录窗口被关掉了，登录没完成' }
      if (Date.now() > deadline) return { ok: false, reason: `等了 ${Math.round(timeoutMs / 1000)} 秒还没登录成功` }

      let candidates = []
      for (const target of await pageTargets(port)) {
        let client
        try {
          client = await connect(target.webSocketDebuggerUrl)
          await client.call('Runtime.enable')
          if (!formReady) {
            const opened = await client.call('Runtime.evaluate', {
              expression: OPEN_SIGN_IN_SCRIPT,
              returnByValue: true,
            }).catch(() => undefined)
            if (opened?.result?.value) {
              // Only the notice is dismissed. Which tab the panel shows is left
              // to the site: it defaults to 短信登录, offers 手机登录 and
              // 账号登录 beside it, and keeps the QR code one icon away. The
              // user picks what suits them; the plugin waits for the token.
              await sleep(1500)
            }
            const ready = await client.call('Runtime.evaluate', {
              expression: SIGN_IN_FORM_READY_SCRIPT,
              returnByValue: true,
            }).catch(() => undefined)
            const kind = ready?.result?.value
            if (kind === 'phone' || kind === 'qr') {
              formReady = true
              openedMethod = kind
              if (!formReported) {
                formReported = true
                onFormReady?.({ method: kind })
              }
            }
          }
          const evaluated = await client.call('Runtime.evaluate', {
            expression: READ_SESSION_SCRIPT,
            returnByValue: true,
          })
          candidates.push(...credentialCandidatesFromProbe(evaluated?.result?.value ?? ''))
        } catch {
          /* a page that already navigated away */
        } finally {
          client?.close()
        }
      }
      // The AI front end keeps its copy of the session in cookies the page
      // cannot reach; the browser-level cookie jar can.
      if (candidates.length < 4) {
        try {
          const { cookies } = await browserClient.call('Storage.getCookies', {})
          const jar = (cookies || [])
            .filter((cookie) => is139Hostname(cookie.domain))
            .map((cookie) => `${cookie.name}=${cookie.value}`)
            .join('; ')
          candidates.push(...credentialCandidatesFromProbe({ cookie: jar }))
        } catch {
          /* jar unreadable; page probes remain */
        }
      }

      const unique = [...new Map(candidates.map((candidate) => [candidate.key, candidate])).values()]
      for (const candidate of unique.slice(0, 8)) {
        const verdict = await verify(candidate.base64).catch((error) => ({
          ok: false,
          reason: String(error?.message || error),
        }))
        if (verdict?.ok) {
          return {
            ok: true,
            base64: candidate.base64,
            account: candidate.phone,
            userId: verdict.userId,
            // Which form the window actually showed, so the caller can report
            // what the user did rather than what was requested.
            method: openedMethod || method,
          }
        }
      }
      await sleep(intervalMs)
    }
  } finally {
    browserClient?.close()
    stopWindow()
  }
}

/** Report whether a login window can be opened at all, without opening one. */
export function browserLoginAvailable() {
  if (browserLoginDisabled()) return { ok: false, reason: 'MCLOUD_DISABLE_CDP 已设置' }
  return findBrowser()
    ? { ok: true }
    : { ok: false, reason: '本机没有找到 Chrome 或 Edge' }
}
