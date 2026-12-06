window.__ModuleLoader__.load({
  id: 'dsh-mcloud-lingxi',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /** Locale namespace this section reads its copy from. */
    const LOCALE_NAMESPACE = 'settings.mcloudLingxi'
    /** Slot id, also the account section's stable key. */
    const SECTION_ID = 'dsh-mcloud-lingxi'

    /** The credential reference the Host half reads the token from. */
    const CREDENTIAL_REF = 'MCLOUD_API_KEY'

    /**
     * This section's copy, one dictionary per language.
     *
     * Registered at run time rather than shipped as a `locale/*.json` resource.
     * A bundle's locale files describe the plugin entry — its title and
     * description on the Plugins page — while a settings section's own strings
     * have to arrive through the locale service, or the card renders raw keys
     * like `title` and `signedIn`.
     */
    const COPY = {
      zh: {
        nav: '移动云盘',
        title: '移动云盘灵犀',
        intro: '登录一次，灵犀的模型就会出现在模型选择器里。',
        loading: '正在读取登录状态…',
        readFailed: '读不到登录状态：{reason}',
        signedIn: '已登录：{masked}',
        savedToken: '已保存的令牌',
        signedOut: '还没有登录。',
        tokenLabel: 'Basic 令牌',
        tokenPlaceholder: '粘贴 Basic … 或它的 Base64 部分',
        tokenHelp: '从云盘登录响应里取 Basic 那一条。也可以只粘 Base64 部分，或 mobile:手机号:令牌。',
        save: '保存令牌',
        saving: '保存中…',
        clear: '退出登录',
        saved: '令牌已保存，下一轮对话立刻生效。',
        cleared: '已清除令牌。',
        emptyToken: '先粘贴一条令牌。',
        saveFailed: '保存失败：{reason}',
        browserNote: '想用手机号验证码登录，在对话里运行 /mcloud-login；它会开一个浏览器窗口。',
      },
      en: {
        nav: 'Mobile Cloud',
        title: 'China Mobile Cloud Lingxi',
        intro: "Sign in once and Lingxi's models appear in the model picker.",
        loading: 'Reading sign-in state…',
        readFailed: 'Cannot read sign-in state: {reason}',
        signedIn: 'Signed in: {masked}',
        savedToken: 'a saved token',
        signedOut: 'Not signed in yet.',
        tokenLabel: 'Basic token',
        tokenPlaceholder: 'Paste Basic … or its base64 payload',
        tokenHelp: 'Take the Basic value from the cloud disk login response. The base64 payload alone, or mobile:phone:token, works too.',
        save: 'Save token',
        saving: 'Saving…',
        clear: 'Sign out',
        saved: 'Token saved. The next turn uses it immediately.',
        cleared: 'Token cleared.',
        emptyToken: 'Paste a token first.',
        saveFailed: 'Save failed: {reason}',
        browserNote: 'To sign in with a phone number and SMS code, run /mcloud-login in the conversation; it opens a browser window.',
      },
    }

    /** Fill `{name}` placeholders in one localized string. */
    function fill(template, values) {
      if (!values) return template
      return Object.entries(values).reduce(
        (text, [key, value]) => text.replace(new RegExp(`\\{${key}\\}`, 'g'), String(value)),
        template,
      )
    }

    /**
     * The account section: sign-in state, and the two ways to change it.
     *
     * Everything it shows comes from the credential seam, which is the same
     * place the Host half reads. That keeps one source of truth: a token pasted
     * here is the token the adapter uses on the next request, with no restart
     * and no second copy.
     *
     * `remote` is read through a getter rather than captured once, because a
     * reconnect replaces the remote object; a card holding the old one would
     * write to a dead channel.
     */
    function AccountSection(props) {
      const { t, remote } = props
      const [state, setState] = React.useState({ status: 'loading' })
      const [draft, setDraft] = React.useState('')
      const [busy, setBusy] = React.useState(false)
      const [message, setMessage] = React.useState(null)

      const describe = React.useCallback(async () => {
        try {
          const credentials = remote.credentials
          const described = await credentials.describe([CREDENTIAL_REF])
          const info = described.ok ? described.value?.[CREDENTIAL_REF] : undefined
          setState({
            status: 'ready',
            configured: info?.configured === true,
            masked: info?.masked ?? '',
            writable: info?.writable === true,
          })
        } catch (error) {
          setState({ status: 'failed', reason: String(error?.message ?? error) })
        }
      }, [remote])

      React.useEffect(() => {
        void describe()
      }, [describe])

      const save = React.useCallback(async () => {
        const value = draft.trim()
        if (!value) {
          setMessage({ kind: 'error', text: t('emptyToken') })
          return
        }
        setBusy(true)
        setMessage(null)
        try {
          const credentials = remote.credentials
          const written = await credentials.set(CREDENTIAL_REF, value)
          if (!written.ok) {
            setMessage({ kind: 'error', text: fill(t('saveFailed'), { reason: written.error?.message ?? '' }) })
            return
          }
          setDraft('')
          setMessage({ kind: 'ok', text: t('saved') })
          await describe()
        } finally {
          setBusy(false)
        }
      }, [draft, describe, remote, t])

      const clear = React.useCallback(async () => {
        setBusy(true)
        setMessage(null)
        try {
          const credentials = remote.credentials
          const removed = await credentials.unset(CREDENTIAL_REF)
          if (!removed.ok) {
            setMessage({ kind: 'error', text: fill(t('saveFailed'), { reason: removed.error?.message ?? '' }) })
            return
          }
          setMessage({ kind: 'ok', text: t('cleared') })
          await describe()
        } finally {
          setBusy(false)
        }
      }, [describe, remote, t])

      const heading = h('h2', { className: 'mcloud-title' }, t('title'))
      const intro = h('p', { className: 'mcloud-intro' }, t('intro'))

      if (state.status === 'loading') {
        return h('div', { className: 'mcloud-section' }, heading, intro,
          h('p', { className: 'mcloud-hint' }, t('loading')))
      }
      if (state.status === 'failed') {
        return h('div', { className: 'mcloud-section' }, heading, intro,
          h('p', { className: 'mcloud-error' }, fill(t('readFailed'), { reason: state.reason })))
      }

      const statusLine = state.configured
        ? h('p', { className: 'mcloud-status' }, fill(t('signedIn'), { masked: state.masked || t('savedToken') }))
        : h('p', { className: 'mcloud-status mcloud-status-out' }, t('signedOut'))

      const input = h('input', {
        className: 'mcloud-input',
        type: 'password',
        value: draft,
        placeholder: t('tokenPlaceholder'),
        spellCheck: false,
        autoComplete: 'new-password',
        disabled: busy || !state.writable,
        onChange: (event) => setDraft(event.target.value),
        onKeyDown: (event) => {
          if (event.key === 'Enter') void save()
        },
      })

      const saveButton = h('button', {
        type: 'button',
        className: 'mcloud-button mcloud-button-primary',
        disabled: busy || !state.writable || draft.trim().length === 0,
        onClick: () => void save(),
      }, busy ? t('saving') : t('save'))

      const clearButton = state.configured
        ? h('button', {
          type: 'button',
          className: 'mcloud-button',
          disabled: busy || !state.writable,
          onClick: () => void clear(),
        }, t('clear'))
        : null

      const feedback = message
        ? h('p', {
          className: message.kind === 'error' ? 'mcloud-error' : 'mcloud-ok',
          role: 'status',
          'aria-live': 'polite',
        }, message.text)
        : null

      const help = h('p', { className: 'mcloud-hint' }, t('tokenHelp'))

      return h('div', { className: 'mcloud-section' },
        heading,
        intro,
        statusLine,
        h('label', { className: 'mcloud-label', htmlFor: 'mcloud-token' }, t('tokenLabel')),
        input,
        help,
        h('div', { className: 'mcloud-actions' }, saveButton, clearButton),
        feedback,
        h('p', { className: 'mcloud-hint' }, t('browserNote')))
    }

    /**
     * The section's injector reads the live remote on every render.
     *
     * A registration-time capture would go stale across a reconnect: the
     * connection plugin replaces the remote object, and a card holding the old
     * one would write to a channel nobody is listening on.
     */
    function createInjector(ctx, t) {
      return () => ({
        t,
        get remote() {
          return ctx.remote
        },
      })
    }

    /** Styles, scoped to this section and built from host theme tokens. */
    const STYLES = `
.mcloud-section{display:flex;flex-direction:column;gap:10px;padding:4px 0 12px}
.mcloud-title{margin:0;font-size:16px;font-weight:500;line-height:24px;color:var(--dsw-alias-label-primary)}
.mcloud-intro{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.mcloud-status{margin:4px 0 0;font-size:12px;line-height:18px;color:var(--dsw-alias-state-success-primary)}
.mcloud-status-out{color:var(--dsw-alias-label-tertiary)}
.mcloud-label{font-size:12px;font-weight:500;color:var(--dsw-alias-label-secondary);margin-top:4px}
.mcloud-input{box-sizing:border-box;width:100%;height:32px;padding:0 10px;border-radius:8px;
  border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);
  color:var(--dsw-alias-label-primary);font:inherit;outline:none}
.mcloud-input:focus{border-color:var(--dsw-alias-brand-primary)}
.mcloud-input::placeholder{color:var(--dsw-alias-label-dimmed)}
.mcloud-input:disabled{opacity:.5;cursor:not-allowed}
.mcloud-hint{margin:0;font-size:11px;line-height:17px;color:var(--dsw-alias-label-tertiary)}
.mcloud-actions{display:flex;gap:8px;margin-top:4px}
.mcloud-button{box-sizing:border-box;height:32px;padding:0 12px;border-radius:16px;font:inherit;
  cursor:pointer;border:1px solid var(--dsw-alias-border-l2);background:transparent;
  color:var(--dsw-alias-label-primary)}
.mcloud-button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
.mcloud-button:disabled{opacity:.4;cursor:not-allowed}
.mcloud-button-primary{background:var(--dsw-alias-button-primary-fill);
  color:var(--dsw-alias-label-primary-foreground);border-color:transparent}
.mcloud-button-primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover)}
.mcloud-error{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-state-error-primary)}
.mcloud-ok{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-state-success-primary)}
`

    /**
     * Styles rendered as an element rather than inserted into the document.
     *
     * The React tree owns the rule block, so unmounting the section removes it
     * with everything else. A document-level insert would need its own cleanup
     * and could outlive the component.
     */
    function SectionStyles() {
      return h('style', { 'data-mcloud-lingxi': '' }, STYLES)
    }

    /**
     * A small cloud glyph for the settings navigation.
     *
     * The owner supplies the square edge and the selected state, so the glyph
     * matches whichever row size the shell is using rather than assuming one.
     *
     * @param props the navigation row's presentation.
     */
    function NavIcon(props) {
      const size = typeof props?.size === 'number' && props.size > 0 ? props.size : 16
      return h('svg', {
        viewBox: '0 0 64 64',
        width: size,
        height: size,
        'aria-hidden': true,
        focusable: false,
        style: { display: 'block', opacity: props?.active === false ? 0.75 : 1 },
      },
      h('path', {
        d: 'M20 42a9 9 0 0 1-1-17.9 12.4 12.4 0 0 1 23.3 3.2A7.8 7.8 0 0 1 41.5 42z',
        fill: 'currentColor',
        fillOpacity: 0.92,
      }))
    }

    return {
      inject: ['slots', 'locale', 'remote', 'remote.credentials'],
      apply(ctx) {
        // Registering the copy is what makes `t()` resolve real text: without
        // it the locale service returns the key itself and the card renders
        // identifiers instead of sentences.
        ctx.effect(() => ctx.locale.register(LOCALE_NAMESPACE, COPY), 'mcloud-lingxi: section copy')

        const boundT = ctx.locale.bind(LOCALE_NAMESPACE)
        const t = (key, values) => fill(boundT(key), values)
        const injectSection = createInjector(ctx, t)

        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: SECTION_ID,
          order: 40,
          label: () => boundT('nav'),
          locale: LOCALE_NAMESPACE,
          inject: injectSection,
        }, (props) => h(React.Fragment, null, h(SectionStyles), h(AccountSection, props))))

        ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
          name: 'settings.section.icon',
          id: SECTION_ID,
        }, NavIcon))
      },
    }
  },
})
