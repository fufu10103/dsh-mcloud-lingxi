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
     * The route the Host half registers for browser sign-in.
     *
     * A bundle's Client half cannot call its Host half directly, but the Host can
     * register an exact route on Connection's authenticated `/api` channel. This
     * is that address: a same-origin `fetch` carrying the page cookie reaches it.
     */
    const SIGN_IN_ROUTE = '/api/mcloud-lingxi/login'
    const STATUS_ROUTE = '/api/mcloud-lingxi/status'
    const DOCK_ROUTE = '/api/mcloud-lingxi/dock'
    const ENABLED_MODELS_ROUTE = '/api/mcloud-lingxi/enabled-models'

    const DOCK_STYLES = `
.mcloud-credits-dock{position:relative;display:inline-flex;align-items:center;min-width:0;max-width:100%;font:inherit}
.mcloud-credits-trigger{box-sizing:border-box;max-width:100%;min-width:0;padding:3px 7px;border:1px solid transparent;border-radius:7px;
  background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:11px;line-height:16px;cursor:pointer;white-space:nowrap;
  overflow:hidden;text-overflow:ellipsis}
.mcloud-credits-trigger:hover:not(:disabled),.mcloud-credits-trigger[aria-expanded="true"]{background:var(--dsw-alias-interactive-bg-hover);
  border-color:var(--dsw-alias-border-l2);color:var(--dsw-alias-label-primary)}
.mcloud-credits-trigger:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.mcloud-credits-trigger:disabled{opacity:.55;cursor:default}
.mcloud-credits-panel{position:fixed;z-index:10000;box-sizing:border-box;width:300px;max-width:calc(100vw - 16px);
  padding:12px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;
  background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);
  box-shadow:0 8px 28px rgba(0,0,0,.18);font:inherit;text-align:left}
.mcloud-credits-heading{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:0 0 10px;
  font-size:12px;font-weight:500;line-height:18px;color:var(--dsw-alias-label-primary)}
.mcloud-credits-refresh{flex:none;padding:2px 7px;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;
  background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:11px;line-height:16px;cursor:pointer}
.mcloud-credits-refresh:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.mcloud-credits-refresh:disabled{opacity:.5;cursor:default}
.mcloud-credits-list{display:flex;flex-direction:column;gap:8px;margin:0;padding:0;list-style:none}
.mcloud-credits-account{display:flex;align-items:center;gap:7px;min-width:0;font-size:12px;line-height:18px}
.mcloud-credits-dot{flex:none;width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-label-dimmed)}
.mcloud-credits-dot-ok{background:var(--dsw-alias-state-success-primary)}
.mcloud-credits-dot-error{background:var(--dsw-alias-state-error-primary)}
.mcloud-credits-name{min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-secondary)}
.mcloud-credits-balance{flex:none;color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums}
.mcloud-credits-empty{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.mcloud-credits-footnote{margin:10px 0 0;padding-top:8px;border-top:1px solid var(--dsw-alias-border-l2);
  font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary)}
.mcloud-credits-settings{display:flex;flex-direction:column;gap:10px;margin:12px 0 0;padding:12px 0 0;
  border-top:1px solid var(--dsw-alias-border-l2)}
.mcloud-credits-settings-title{margin:0;font-size:12px;font-weight:500;line-height:18px;color:var(--dsw-alias-label-primary)}
.mcloud-credits-check{display:flex;align-items:center;gap:7px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.mcloud-credits-check input{flex:none;margin:0;accent-color:var(--dsw-alias-brand-primary)}
.mcloud-credits-check input:disabled{cursor:not-allowed}
.mcloud-credits-models{display:flex;flex-direction:column;gap:7px;max-height:240px;overflow:auto;margin:0;padding:0}
.mcloud-credits-message{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-state-error-primary)}
.mcloud-credits-message-ok{color:var(--dsw-alias-state-success-primary)}
.mcloud-credits-model-name{min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mcloud-credits-model-ratio{flex:none;font-size:11px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}
`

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
        browserSignIn: '用浏览器登录',
        browserOpening: '正在打开登录窗口…',
        browserWaiting: '登录窗口已打开：扫码，或用手机号收短信。登录成功后这里会自动更新。',
        browserDone: '登录成功：{account}',
        browserFailed: '登录没完成：{reason}',
        browserTimeout: '等太久了，登录窗口可能已经关掉。再试一次。',
        browserDivider: '或者粘贴一条令牌',
        browserNote: '登录窗口开在这台机器上。需要 Chrome 或 Edge。',
        creditsDock: '剩余额度 {amount}',
        creditsDockPanelTitle: '账号剩余额度',
        creditsDockRefresh: '刷新',
        creditsDockRefreshing: '刷新中…',
        creditsDockEmpty: '暂无账号，请先登录。',
        creditsDockUpdated: '最近刷新 {time}',
        creditsDockExhausted: '剩余额度不足',
        creditsDockPerAccountNote: '额度按账号分别统计',
        dockProvider: 'Provider 移动云盘灵犀',
        dockModel: '模型 {name}',
        dockNoModel: '未选择模型',
        displayTitle: '显示',
        displayCredits: '显示剩余额度',
        displayModelDetail: '显示模型与倍率',
        modelsTitle: '模型',
        modelsSave: '保存模型',
        modelsSaved: '模型选择已保存。',
        modelsEmpty: '暂无可选模型，请先登录。',
        unit: 'Token',
        tabAccount: '账号',
        tabModels: '模型',
        tabDisplay: '显示',
        modelsSelected: '已选 {selected} / {total}',
        modelsOnlyEnabled: '仅勾选的模型会出现在 DSH 模型选择器里；全选等于不限制。图片输入对所有模型开放（云端视觉处理，通常由火山引擎完成）。',
        modelsAllSelect: '全选',
        capThinking: '可思考',
        capSearch: '联网',
        capText: '文本',
        capVision: '原生多模态',
        modelCtx: '上下文 {value}字',
        modelCtxUnknown: '上下文 —',
        modelOut: '输出 {value}',
        modelOutUnknown: '输出 —',
        displayHint: '这两项只管输入框工具行那一条显示什么，不影响任何请求。底部每 60 秒重新读一次设置，改动最多一分钟后生效。',
        displayCreditsDesc: '显示「剩余额度 N」，点开可看各账号剩余额度明细。',
        displayModelDetailDesc: '在额度右边显示当前模型与倍率；Provider 移动云盘灵犀 是身份标识，不受开关控制。',
        displayNotWritable: '这个宿主没给插件开配置存储，开关只能看不能改。',
        modelsNotWritable: '当前宿主只读，模型选择无法保存。',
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
        browserSignIn: 'Sign in with a browser',
        browserOpening: 'Opening the sign-in window…',
        browserWaiting: 'The window is open: scan the code, or enter your phone number for an SMS code. This card updates when you finish.',
        browserDone: 'Signed in: {account}',
        browserFailed: 'Sign-in did not finish: {reason}',
        browserTimeout: 'Timed out. The window was probably closed. Try again.',
        browserDivider: 'Or paste a token',
        browserNote: 'The window opens on this machine. It needs Chrome or Edge.',
        creditsDock: 'Remaining credits: {amount}',
        creditsDockPanelTitle: 'Remaining credits by account',
        creditsDockRefresh: 'Refresh',
        creditsDockRefreshing: 'Refreshing…',
        creditsDockEmpty: 'No accounts yet. Sign in first.',
        creditsDockUpdated: 'Last refreshed {time}',
        creditsDockExhausted: 'Insufficient remaining credits',
        creditsDockPerAccountNote: 'Credits are tracked separately for each account',
        dockProvider: 'Provider China Mobile Cloud Lingxi',
        dockModel: 'Model: {name}',
        dockNoModel: 'No model selected',
        displayTitle: 'Display',
        displayCredits: 'Show remaining credits',
        displayModelDetail: 'Show model and ratio',
        modelsTitle: 'Models',
        modelsSave: 'Save models',
        modelsSaved: 'Model selection saved.',
        modelsEmpty: 'No models available yet. Sign in first.',
        unit: 'Token',
        tabAccount: 'Account',
        tabModels: 'Models',
        tabDisplay: 'Display',
        modelsSelected: '{selected} / {total} selected',
        modelsOnlyEnabled: 'Only checked models appear in the DSH model picker; select all means no limit. Image input is available on every model (cloud-side vision, usually Volcano Engine).',
        modelsAllSelect: 'Select all',
        capThinking: 'Thinking',
        capSearch: 'Search',
        capText: 'Text',
        capVision: 'Native multimodal',
        modelCtx: 'ctx {value} chars',
        modelCtxUnknown: 'ctx —',
        modelOut: 'out {value}',
        modelOutUnknown: 'out —',
        displayHint: 'These two only change what the line in the composer tool row shows; nothing here touches a request. The bar re-reads settings every 60 seconds, so a change can take up to a minute.',
        displayCreditsDesc: 'Show "Credits: N" in the composer tool row; click it for per-account details.',
        displayModelDetailDesc: 'Show the current model and rate next to the credits; the provider name is a fixed identity label and is not affected.',
        displayNotWritable: 'This host gives the plugin nowhere to persist settings, so the switches are read-only.',
        modelsNotWritable: 'This host is read-only, model selection cannot be saved.',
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

    /** Shorten the labelled name without losing the useful model family. */
    function baseModelName(name) {
      return String(name || '')
        .replace(/[（(][^）)]*(?:思考|推理|reasoning|thinking|vision|image|audio)[^）)]*[）)]/gi, '')
        .replace(/[（(][^）)]*[）)]/g, '')
        .trim()
    }

    /** Locale-independent compact quota formatting, in whole Token units. */
    function formatCreditAmount(value) {
      const amount = Number(value)
      if (!Number.isFinite(amount)) return '—'
      if (Math.abs(amount) >= 1e8) return `${(amount / 1e8).toFixed(1)}亿`
      if (Math.abs(amount) >= 1e4) return `${(amount / 1e4).toFixed(1)}万`
      return String(Math.trunc(amount))
    }

    function creditErrorReason(data) {
      const reason = data?.creditsError || data?.accounts?.[0]?.creditsError || data?.reason
      return reason ? String(reason).slice(0, 240) : ''
    }

    function accountRows(data) {
      const accounts = Array.isArray(data?.accounts)
        ? data.accounts.filter((account) => account && typeof account === 'object')
        : []
      const rows = accounts.length
        ? accounts
        : data?.account
          ? [{
            id: data.account,
            label: data.account,
            credits: data.credits,
            creditsError: data.creditsError,
          }]
          : []
      return rows.map((account, index) => {
        const balance = account.credits?.balance
        return {
          key: `${account.id || account.label || 'account'}:${index}`,
          label: account.label || account.id || account.account || `#${index + 1}`,
          balance: Number.isFinite(Number(balance)) ? Number(balance) : null,
          exhausted: Number(balance) <= 0,
          error: Boolean(account.creditsError),
        }
      })
    }

    function isDockAvailable(data) {
      if (data?.signedIn === false) return false
      const accounts = accountRows(data)
      return accounts.some((account) => account.balance !== null)
    }

    function dockErrorMessage(error, data) {
      const reason = error?.message || creditErrorReason(data)
      return reason ? String(reason).slice(0, 240) : `HTTP ${error?.status || ''}`.trim()
    }

    /** Resolve an axis-aligned fixed box from its transformed containing block. */
    function positionFloatingBox(element, trigger, gap) {
      const anchor = trigger.getBoundingClientRect()
      const box = element.getBoundingClientRect()
      const parentBox = element.offsetParent?.getBoundingClientRect()
      const originX = parentBox ? parentBox.left - (element.offsetLeft || 0) : 0
      const originY = parentBox ? parentBox.top - (element.offsetTop || 0) : 0
      const width = box.width || element.offsetWidth
      const height = box.height || element.offsetHeight
      const viewportWidth = window.innerWidth
      const viewportHeight = window.innerHeight
      const left = Math.min(Math.max(8, anchor.left), Math.max(8, viewportWidth - width - 8))
      const above = anchor.top - height - gap >= 8
      const top = above
        ? anchor.top - height - gap
        : Math.min(anchor.bottom + gap, Math.max(8, viewportHeight - height - 8))
      return {
        left: `${Math.round(left - originX)}px`,
        top: `${Math.round(top - originY)}px`,
      }
    }

    /**
     * Inline quota button and account popover, shared by both composer slots.
     *
     * The popover is a fixed child of this component, never a document.body
     * child. It is measured before paint and translated through the offset
     * parent's transformed origin. A document-level listener only closes it;
     * it owns no DOM nodes.
     */
    function CreditDock(props) {
      const { t, zone } = props
      const [, setProjectionRevision] = React.useState(0)
      const selection = props.useProjection?.('modelSelection')
      const current = selection?.next ?? selection?.lastUsed
      const provider = typeof current === 'string' ? current : current?.provider
      const [data, setData] = React.useState(null)
      const [refreshing, setRefreshing] = React.useState(false)
      const [open, setOpen] = React.useState(false)
      const [updatedAt, setUpdatedAt] = React.useState(null)
      const [error, setError] = React.useState('')
      const panelRef = React.useRef(null)
      const triggerRef = React.useRef(null)
      const mountedRef = React.useRef(true)
      const requestRef = React.useRef(null)
      const lastProviderRef = React.useRef(provider)

      // The projection is a live store rather than a React subscription. Refresh
      // this leaf on projection changes so signing out or switching provider
      // hides the dock immediately.
      React.useEffect(() => {
        const projection = props.useProjection
        if (typeof projection?.subscribe !== 'function') return undefined
        const unsubscribe = projection.subscribe(
          (event) => {
            if (event?.kind === 'modelSelection' || event?.type === 'modelSelection') {
              setProjectionRevision((revision) => revision + 1)
            }
          },
        )
        return () => {
          if (typeof unsubscribe === 'function') unsubscribe()
        }
      }, [props.useProjection])

      const refresh = React.useCallback(async (force = false) => {
        if (requestRef.current) return requestRef.current
        const request = (async () => {
          setRefreshing(true)
          setError('')
          try {
            const response = await fetch(force ? `${STATUS_ROUTE}?force=1` : STATUS_ROUTE, {
              credentials: 'same-origin',
            })
            const next = await response.json().catch(() => ({}))
            if (!mountedRef.current) return
            if (!response.ok) {
              setError(dockErrorMessage({ status: response.status }, next))
              return
            }
            setData(next)
            setUpdatedAt(new Date())
          } catch (reason) {
            if (mountedRef.current) setError(dockErrorMessage(reason))
          } finally {
            if (mountedRef.current) setRefreshing(false)
            requestRef.current = null
          }
        })()
        requestRef.current = request
        return request
      }, [])

      React.useEffect(() => {
        mountedRef.current = true
        if (provider !== 'mcloud') return undefined
        void refresh()
        const timer = window.setInterval(() => void refresh(), 60_000)
        return () => {
          mountedRef.current = false
          window.clearInterval(timer)
          requestRef.current = null
        }
      }, [provider, refresh])

      React.useEffect(() => {
        if (provider !== lastProviderRef.current) {
          lastProviderRef.current = provider
          setOpen(false)
          setData(null)
          setUpdatedAt(null)
          setError('')
        }
      }, [provider])

      React.useLayoutEffect(() => {
        if (!open) return undefined
        const panel = panelRef.current
        const trigger = triggerRef.current
        if (!panel || !trigger) return undefined
        const place = () => {
          const position = positionFloatingBox(panel, trigger, 8)
          panel.style.left = position.left
          panel.style.top = position.top
        }
        place()
        const close = (event) => {
          const target = event?.target
          if (target === trigger || trigger?.contains(target)) return
          if (target && panel.contains(target)) return
          setOpen(false)
        }
        const escape = (event) => {
          if (event.key === 'Escape') {
            setOpen(false)
            trigger?.focus?.()
          }
        }
        const onScroll = (event) => {
          if (event?.target && (event.target === trigger || panel.contains(event.target))) return
          setOpen(false)
        }
        document.addEventListener('pointerdown', close, true)
        document.addEventListener('keydown', escape, true)
        window.addEventListener('scroll', onScroll, true)
        window.addEventListener('resize', place)
        return () => {
          document.removeEventListener('pointerdown', close, true)
          document.removeEventListener('keydown', escape, true)
          window.removeEventListener('scroll', onScroll, true)
          window.removeEventListener('resize', place)
        }
      }, [open])

      // All hooks stay above this guard: provider changes are ordinary renders,
      // not conditional hook calls.
      if (provider !== 'mcloud') return null

      const accounts = accountRows(data)
      const rows = accounts.length
        ? accounts
        : [{ key: 'primary', label: data?.account || '—', balance: null, error: true }]
      const hasAccountData = accounts.length > 0
      const currentModelId = current?.model || current?.id || ''
      const modelEntry = Array.isArray(data?.models)
        ? data.models.find((entry) => entry && entry.id === currentModelId)
        : undefined
      const modelName = baseModelName(modelEntry?.name || current?.name || currentModelId)
      const ratioRaw = modelEntry?.ratio ?? current?.ratio
      const ratio = Number.isFinite(Number(ratioRaw)) && ratioRaw !== null && ratioRaw !== undefined && ratioRaw !== ''
        ? Number(ratioRaw)
        : null
      const showCredits = data?.dock?.credits !== false
      const showModel = data?.dock?.modelDetail !== false && Boolean(modelName)
      const modelText = showModel
        ? fill(t('dockModel'), { name: modelName }) + (ratio === null ? '' : ` · ${ratio}x`)
        : ''
      const available = isDockAvailable(data)
      const amount = available
        ? `${formatCreditAmount(data.credits?.balance ?? accounts.reduce((total, account) => total + (account.balance || 0), 0))} ${t('unit')}`
        : data?.signedIn === false
          ? t('creditsDockEmpty')
          : fill(t('creditsDock'), { amount: '—' })
      const segments = []
      if (showCredits) segments.push(amount)
      if (zone === 'dock') {
        segments.push(t('dockProvider'))
        if (modelText) segments.push(modelText)
      }
      const label = segments.filter(Boolean).join(' · ')
      if (!label) return null

      const time = updatedAt
        ? `${String(updatedAt.getHours()).padStart(2, '0')}:${String(updatedAt.getMinutes()).padStart(2, '0')}`
        : '—'
      const panel = open
        ? h('div', {
          ref: panelRef,
          className: 'mcloud-credits-panel',
          role: 'dialog',
          'aria-label': t('creditsDockPanelTitle'),
          onClick: (event) => event.stopPropagation(),
        },
        h('div', { className: 'mcloud-credits-heading' },
          h('span', null, t('creditsDockPanelTitle')),
          h('button', {
            type: 'button',
            className: 'mcloud-credits-refresh',
            disabled: refreshing,
            onClick: () => void refresh(true),
          }, refreshing ? t('creditsDockRefreshing') : t('creditsDockRefresh'))),
        hasAccountData
          ? h('ul', { className: 'mcloud-credits-list' }, rows.map((account) => h('li', {
            key: account.key,
            className: 'mcloud-credits-account',
          },
          h('span', {
            className: `mcloud-credits-dot ${account.error ? 'mcloud-credits-dot-error' : account.balance !== null ? 'mcloud-credits-dot-ok' : ''}`,
            'aria-hidden': true,
          }),
          h('span', { className: 'mcloud-credits-name', title: account.label }, account.label),
          h('span', {
            className: 'mcloud-credits-balance',
            title: account.exhausted ? t('creditsDockExhausted') : undefined,
          }, account.balance === null ? t('creditsDockExhausted') : `${formatCreditAmount(account.balance)} ${t('unit')}`))))
          : h('p', { className: 'mcloud-credits-empty' }, data?.signedIn === false ? t('creditsDockEmpty') : error || t('creditsDockEmpty')),
        error && hasAccountData
          ? h('p', { className: 'mcloud-credits-message', role: 'status' }, error)
          : null,
        h('p', { className: 'mcloud-credits-footnote' },
          `${fill(t('creditsDockUpdated'), { time })} · ${t('creditsDockPerAccountNote')}`))
        : null

      return h(React.Fragment, null,
        h('style', { 'data-mcloud-lingxi': 'credits-dock' }, DOCK_STYLES),
        h('span', { className: 'mcloud-credits-dock' },
          h('button', {
            ref: triggerRef,
            type: 'button',
            className: 'mcloud-credits-trigger',
            title: label,
            'aria-label': label,
            'aria-haspopup': 'dialog',
            'aria-expanded': open,
            onClick: () => setOpen((value) => !value),
          }, label),
          panel))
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
      const [statusData, setStatusData] = React.useState(null)
      const [dockDraft, setDockDraft] = React.useState({ credits: true, modelDetail: true })
      const [modelDraft, setModelDraft] = React.useState([])
      const [settingsBusy, setSettingsBusy] = React.useState('')
      const [settingsMessage, setSettingsMessage] = React.useState(null)
      const [activeTab, setActiveTab] = React.useState('account')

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

      const readStatus = React.useCallback(async () => {
        try {
          const response = await fetch(STATUS_ROUTE, { credentials: 'same-origin' })
          const next = await response.json().catch(() => ({}))
          if (!response.ok) throw new Error(dockErrorMessage({ status: response.status }, next))
          setStatusData(next)
          setDockDraft({
            credits: next.dock?.credits !== false,
            modelDetail: next.dock?.modelDetail !== false,
          })
          const list = Array.isArray(next.models) ? next.models : []
          const enabledIds = list.filter((model) => model.enabled !== false).map((model) => model.id)
          setModelDraft(list.length > 0 && enabledIds.length === list.length ? [] : enabledIds)
        } catch (reason) {
          setSettingsMessage({ kind: 'error', text: fill(t('readFailed'), { reason: dockErrorMessage(reason) }) })
        }
      }, [t])

      React.useEffect(() => {
        void describe()
        void readStatus()
      }, [describe, readStatus])

      const postJson = React.useCallback(async (route, body) => {
        const response = await fetch(route, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
        const result = await response.json().catch(() => ({}))
        if (!response.ok) {
          throw new Error(dockErrorMessage({ status: response.status }, result))
        }
        return result
      }, [])

      const saveDock = React.useCallback(async () => {
        setSettingsBusy('dock')
        setSettingsMessage(null)
        try {
          const result = await postJson(DOCK_ROUTE, {
            credits: dockDraft.credits === true,
            modelDetail: dockDraft.modelDetail === true,
          })
          setStatusData((current) => ({ ...current, dock: result.dock || dockDraft, writable: result.writable }))
        } catch (reason) {
          setSettingsMessage({ kind: 'error', text: fill(t('saveFailed'), { reason: dockErrorMessage(reason) }) })
        } finally {
          setSettingsBusy('')
        }
      }, [dockDraft, postJson, t])

      const saveModels = React.useCallback(async () => {
        setSettingsBusy('models')
        setSettingsMessage(null)
        try {
          const allSelected = (statusData?.models || []).length > 0 && modelDraft.length === 0
          const result = await postJson(ENABLED_MODELS_ROUTE, { enabledModels: allSelected ? [] : modelDraft })
          setStatusData((current) => ({
            ...current,
            models: (current?.models || []).map((model) => ({ ...model, enabled: modelDraft.length === 0 || modelDraft.includes(model.id) })),
            writable: result.writable,
          }))
          setSettingsMessage({ kind: 'ok', text: t('modelsSaved') })
        } catch (reason) {
          setSettingsMessage({ kind: 'error', text: fill(t('saveFailed'), { reason: dockErrorMessage(reason) }) })
        } finally {
          setSettingsBusy('')
        }
      }, [modelDraft, postJson, statusData?.models, t])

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
          await readStatus()
        } finally {
          setBusy(false)
        }
      }, [draft, describe, readStatus, remote, t])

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
          await readStatus()
        } finally {
          setBusy(false)
        }
      }, [describe, readStatus, remote, t])

      /**
       * Set while this card is mounted.
       *
       * The sign-in poll below can outlive the card: the user switches settings
       * sections, or reloads, while a window is still open. Without this guard
       * every tick would call a state setter on an unmounted component, which
       * React reports as a warning and which leaks the loop until it counts out.
       */
      const mounted = React.useRef(true)
      React.useEffect(() => {
        mounted.current = true
        return () => {
          mounted.current = false
        }
      }, [])

      /**
       * Open the browser sign-in window.
       *
       * The Host answers the start request immediately, because the window
       * stays open until a human scans a code or types an SMS code. This then
       * polls for the outcome, so the card turns into "signed in" on its own
       * when the window closes.
       */
      const signInWithBrowser = React.useCallback(async () => {
        setBusy(true)
        setMessage({ kind: 'info', text: t('browserOpening') })
        try {
          const started = await fetch(SIGN_IN_ROUTE, { method: 'POST', credentials: 'include' })
          if (!started.ok) {
            const body = await started.json().catch(() => ({}))
            if (mounted.current) {
              setMessage({ kind: 'error', text: fill(t('browserFailed'), { reason: body.reason || body.error || `HTTP ${started.status}` }) })
            }
            return
          }
          if (mounted.current) setMessage({ kind: 'info', text: t('browserWaiting') })
          // Poll until the Host stops reporting a running attempt.
          for (let attempt = 0; attempt < 200; attempt++) {
            await new Promise((resolve) => setTimeout(resolve, 2000))
            if (!mounted.current) return
            const polled = await fetch(SIGN_IN_ROUTE, { credentials: 'include' })
            if (!polled.ok) continue
            const state = await polled.json().catch(() => ({}))
            if (state.phase === 'done') {
              if (mounted.current) {
                setMessage({ kind: 'ok', text: fill(t('browserDone'), { account: state.account || '' }) })
              }
              await describe()
              await readStatus()
              return
            }
            if (state.phase === 'failed') {
              if (mounted.current) {
                setMessage({ kind: 'error', text: fill(t('browserFailed'), { reason: state.reason || '' }) })
              }
              return
            }
          }
          if (mounted.current) setMessage({ kind: 'error', text: t('browserTimeout') })
        } catch (error) {
          if (mounted.current) {
            setMessage({ kind: 'error', text: fill(t('browserFailed'), { reason: String(error?.message ?? error) }) })
          }
        } finally {
          if (mounted.current) setBusy(false)
        }
      }, [describe, readStatus, t])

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

      const browserButton = h('button', {
        type: 'button',
        className: 'mcloud-button mcloud-button-primary',
        disabled: busy,
        onClick: () => void signInWithBrowser(),
      }, t('browserSignIn'))

      const saveButton = h('button', {
        type: 'button',
        className: 'mcloud-button',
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
          className: message.kind === 'error'
            ? 'mcloud-error'
            : message.kind === 'ok' ? 'mcloud-ok' : 'mcloud-info',
          role: 'status',
          'aria-live': 'polite',
        }, message.text)
        : null

      const divider = h('p', { className: 'mcloud-divider' }, t('browserDivider'))
      const help = h('p', { className: 'mcloud-hint' }, t('tokenHelp'))
      const writable = statusData?.writable === true
      const models = statusData?.models || []
      const settingsFeedback = settingsMessage
        ? h('p', {
          className: settingsMessage.kind === 'error' ? 'mcloud-credits-message' : 'mcloud-credits-message mcloud-credits-message-ok',
          role: 'status',
          'aria-live': 'polite',
        }, settingsMessage.text)
        : null
      const displaySettings = h('section', { className: 'mcloud-panel mcloud-credits-settings', 'aria-label': t('displayTitle') },
        h('div', { className: 'mcloud-settings-head' },
          h('div', { className: 'mcloud-settings-heading' },
            h('h3', { className: 'mcloud-credits-settings-title' }, t('displayTitle')),
            h('p', { className: 'mcloud-hint' }, t('displayHint'))),
          !writable ? h('span', { className: 'mcloud-readonly' }, t('displayNotWritable')) : null),
        h('div', { className: 'mcloud-display-list' },
          h('label', { className: 'mcloud-display-row' },
            h('input', {
              type: 'checkbox',
              checked: dockDraft.credits,
              disabled: !writable || settingsBusy === 'dock',
              onChange: (event) => setDockDraft((value) => ({ ...value, credits: event.target.checked })),
            }),
            h('span', { className: 'mcloud-display-text' },
              h('span', { className: 'mcloud-display-label' }, t('displayCredits')),
              h('span', { className: 'mcloud-display-desc' }, t('displayCreditsDesc')))),
          h('label', { className: 'mcloud-display-row' },
            h('input', {
              type: 'checkbox',
              checked: dockDraft.modelDetail,
              disabled: !writable || settingsBusy === 'dock',
              onChange: (event) => setDockDraft((value) => ({ ...value, modelDetail: event.target.checked })),
            }),
            h('span', { className: 'mcloud-display-text' },
              h('span', { className: 'mcloud-display-label' }, t('displayModelDetail')),
              h('span', { className: 'mcloud-display-desc' }, t('displayModelDetailDesc'))))),
        h('div', { className: 'mcloud-actions mcloud-actions-end' },
          h('button', {
            type: 'button',
            className: 'mcloud-button mcloud-button-primary',
            disabled: !writable || settingsBusy === 'dock',
            onClick: () => void saveDock(),
          }, settingsBusy === 'dock' ? t('saving') : t('save'))))
      const selectedCount = modelDraft.length === 0 ? models.length : modelDraft.filter((id) => models.some((model) => model.id === id)).length
      const modelSettings = h('section', { className: 'mcloud-panel mcloud-credits-settings', 'aria-label': t('modelsTitle') },
        h('div', { className: 'mcloud-models-head' },
          h('div', { className: 'mcloud-settings-heading' },
            h('h3', { className: 'mcloud-credits-settings-title' }, t('modelsTitle')),
            h('p', { className: 'mcloud-hint' }, t('modelsOnlyEnabled'))),
          h('span', { className: 'mcloud-models-count' }, fill(t('modelsSelected'), { selected: selectedCount, total: models.length }))),
        !writable ? h('p', { className: 'mcloud-hint' }, t('modelsNotWritable')) : null,
        models.length
          ? h('div', { className: 'mcloud-model-list' }, models.map((model) => h('label', { key: model.id, className: 'mcloud-model-row' },
            h('input', {
              type: 'checkbox',
              checked: modelDraft.length === 0 || modelDraft.includes(model.id),
              disabled: !writable || settingsBusy === 'models',
              onChange: (event) => {
                const checked = event.target.checked
                setModelDraft((value) => {
                  const selected = value.length === 0 ? models.map((entry) => entry.id) : value
                  return checked
                    ? Array.from(new Set([...selected, model.id]))
                    : selected.filter((id) => id !== model.id)
                })
              },
            }),
            h('span', { className: 'mcloud-model-main' },
              h('span', { className: 'mcloud-model-name', title: model.ability || model.name || model.id }, model.name || model.id),
              h('span', { className: 'mcloud-model-tags' },
                model.vision === true ? h('span', { className: 'mcloud-tag mcloud-tag-modality' }, t('capVision')) : null,
                model.thinking === true ? h('span', { className: 'mcloud-tag' }, t('capThinking')) : null,
                model.search === true ? h('span', { className: 'mcloud-tag' }, t('capSearch')) : null)),
            h('span', { className: 'mcloud-model-meta' },
              h('span', null, model.context ? fill(t('modelCtx'), { value: formatCreditAmount(model.context) }) : t('modelCtxUnknown')),
              h('span', null, model.maxOutput ? fill(t('modelOut'), { value: formatCreditAmount(model.maxOutput) }) : t('modelOutUnknown'))),
            h('span', {
              className: 'mcloud-model-ratio',
              title: Number.isFinite(Number(model.ratio)) ? `Ratio: ${Number(model.ratio)}` : undefined,
            }, Number.isFinite(Number(model.ratio)) ? `${Number(model.ratio)}×` : '—'))))
          : h('div', { className: 'mcloud-models-empty' },
            h('span', { className: 'mcloud-models-empty-icon', 'aria-hidden': true }, '◇'),
            h('p', { className: 'mcloud-hint' }, t('modelsEmpty'))),
        h('div', { className: 'mcloud-actions mcloud-actions-end' },
          h('button', {
            type: 'button',
            className: 'mcloud-button',
            disabled: !writable || models.length === 0 || selectedCount === models.length || settingsBusy === 'models',
            onClick: () => setModelDraft([]),
          }, t('modelsAllSelect')),
          h('button', {
            type: 'button',
            className: 'mcloud-button mcloud-button-primary',
            disabled: !writable || models.length === 0 || settingsBusy === 'models',
            onClick: () => void saveModels(),
          }, settingsBusy === 'models' ? t('saving') : t('modelsSave'))))

      const tabBar = h('div', { className: 'mcloud-tabs', role: 'tablist' },
        h('button', { type: 'button', role: 'tab', 'aria-selected': activeTab === 'account', className: `mcloud-tab${activeTab === 'account' ? ' mcloud-tab-active' : ''}`, onClick: () => setActiveTab('account') }, t('tabAccount')),
        h('button', { type: 'button', role: 'tab', 'aria-selected': activeTab === 'models', className: `mcloud-tab${activeTab === 'models' ? ' mcloud-tab-active' : ''}`, onClick: () => setActiveTab('models') }, t('tabModels')),
        h('button', { type: 'button', role: 'tab', 'aria-selected': activeTab === 'display', className: `mcloud-tab${activeTab === 'display' ? ' mcloud-tab-active' : ''}`, onClick: () => setActiveTab('display') }, t('tabDisplay')))

      const accountPanel = h('div', { className: 'mcloud-panel mcloud-panel-stack' },
        h('div', { className: 'mcloud-actions' }, browserButton),
        feedback,
        divider,
        h('label', { className: 'mcloud-label', htmlFor: 'mcloud-token' }, t('tokenLabel')),
        input,
        help,
        h('div', { className: 'mcloud-actions mcloud-actions-end' }, saveButton, clearButton),
        h('p', { className: 'mcloud-hint' }, t('browserNote')))

      return h('div', { className: 'mcloud-section' },
        heading,
        intro,
        statusLine,
        tabBar,
        activeTab === 'account' ? accountPanel : null,
        activeTab === 'models' ? modelSettings : null,
        activeTab === 'display' ? displaySettings : null,
        settingsFeedback)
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
.mcloud-info{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.mcloud-divider{margin:8px 0 0;padding-top:10px;font-size:11px;
  border-top:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-tertiary)}
.mcloud-ok{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-state-success-primary)}
.mcloud-tabs{display:inline-flex;gap:2px;margin:2px 0 12px;padding:3px;border-radius:12px;background:var(--dsw-alias-bg-layer-2)}
.mcloud-tab{box-sizing:border-box;height:28px;padding:0 16px;border:1px solid transparent;border-radius:9px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;font-weight:400;cursor:pointer;white-space:nowrap}
.mcloud-tab:hover:not(:disabled){color:var(--dsw-alias-label-primary)}
.mcloud-tab-active{background:var(--dsw-alias-bg-layer-1);border-color:var(--dsw-alias-border-l2);color:var(--dsw-alias-label-primary);font-weight:600}
.mcloud-tab:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.mcloud-panel{display:flex;flex-direction:column;gap:10px;padding:14px 16px 16px;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-alias-bg-layer-1)}
.mcloud-panel-stack{padding:16px}
.mcloud-credits-settings{display:flex;flex-direction:column;gap:14px;margin:0}
.mcloud-credits-settings-title{margin:0;font-size:13px;font-weight:600;line-height:20px;color:var(--dsw-alias-label-primary)}
.mcloud-credits-check{display:flex;align-items:center;gap:8px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.mcloud-credits-check input{flex:none;margin:0;accent-color:var(--dsw-alias-brand-primary)}
.mcloud-settings-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px}
.mcloud-settings-heading{display:flex;flex-direction:column;gap:4px;min-width:0}
.mcloud-readonly{flex:none;max-width:220px;font-size:11px;line-height:17px;color:var(--dsw-alias-label-tertiary)}
.mcloud-display-list{display:flex;flex-direction:column;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;overflow:hidden}
.mcloud-display-row{display:flex;align-items:flex-start;gap:10px;padding:12px;background:var(--dsw-alias-bg-layer-1);cursor:pointer}
.mcloud-display-row+.mcloud-display-row{border-top:1px solid var(--dsw-alias-border-l2)}
.mcloud-display-row:hover{background:var(--dsw-alias-interactive-bg-hover)}
.mcloud-display-row input{flex:none;margin:2px 0 0;accent-color:var(--dsw-alias-brand-primary);cursor:pointer}
.mcloud-display-row input:disabled{cursor:not-allowed}
.mcloud-display-text{display:flex;flex-direction:column;gap:3px;min-width:0}
.mcloud-display-label{font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary)}
.mcloud-display-desc{font-size:11px;line-height:17px;color:var(--dsw-alias-label-tertiary)}
.mcloud-actions-end{justify-content:flex-end;flex-wrap:wrap}
.mcloud-credits-message{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-state-error-primary)}
.mcloud-credits-message-ok{color:var(--dsw-alias-state-success-primary)}
.mcloud-models-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
.mcloud-models-count{flex:none;padding:2px 8px;border-radius:10px;background:var(--dsw-alias-bg-layer-2);font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}
.mcloud-model-list{display:flex;flex-direction:column;gap:8px;max-height:360px;overflow:auto;margin:0;padding:0 2px 2px 0}
.mcloud-model-row{display:flex;align-items:center;gap:10px;padding:10px 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-1);font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);cursor:pointer;transition:background .12s,border-color .12s}
.mcloud-model-row:hover{background:var(--dsw-alias-interactive-bg-hover);border-color:var(--dsw-alias-border-l3)}
.mcloud-model-row:has(input:checked){border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-layer-2)}
.mcloud-model-row:has(input:disabled){cursor:not-allowed;opacity:.6}
.mcloud-model-row input{flex:none;margin:0;accent-color:var(--dsw-alias-brand-primary);cursor:pointer}
.mcloud-model-main{display:flex;align-items:center;gap:8px;min-width:120px;flex:1}
.mcloud-model-name{min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-primary);font-size:13px;font-weight:500}
.mcloud-model-tags{display:inline-flex;gap:4px;flex:none}
.mcloud-tag{flex:none;padding:0 6px;border:1px solid var(--dsw-alias-border-l3);border-radius:6px;font-size:10px;line-height:16px;background:var(--dsw-alias-bg-layer-3);color:var(--dsw-alias-label-secondary)}
.mcloud-model-meta{display:flex;gap:10px;flex:none;font-size:11px;line-height:18px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}
.mcloud-model-meta>span+span{position:relative}
.mcloud-model-meta>span+span:before{content:"·";position:absolute;left:-6px;color:var(--dsw-alias-label-dimmed)}
.mcloud-model-ratio{box-sizing:border-box;flex:none;min-width:44px;padding:0 6px;border-radius:6px;background:var(--dsw-alias-bg-layer-2);font-size:11px;line-height:20px;text-align:center;color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums}
.mcloud-models-empty{display:flex;flex-direction:column;align-items:center;gap:8px;padding:32px 16px;border:1px dashed var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-2);text-align:center}
.mcloud-models-empty-icon{font-size:24px;line-height:24px;color:var(--dsw-alias-label-dimmed)}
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

        ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
          name: 'conversation.input.left', id: 'mcloud-credits-bar', order: 30, locale: LOCALE_NAMESPACE,
          inject: () => ({ t, zone: 'bar' }),
        }, CreditDock))

        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock', id: 'mcloud-credits', order: 30, locale: LOCALE_NAMESPACE,
          inject: () => ({ t, zone: 'dock' }),
        }, CreditDock))
      },
    }
  },
})
