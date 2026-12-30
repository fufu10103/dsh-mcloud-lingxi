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
    const ACCOUNTS_ROUTE = '/api/mcloud-lingxi/accounts'
    const CHAT_PREFS_ROUTE = '/api/mcloud-lingxi/chat'
    const DRIVE_ROUTE = '/api/mcloud-lingxi/drive'
    const DRIVE_QUOTA_ROUTE = '/api/mcloud-lingxi/drive/quota'
    const DRIVE_LIST_ROUTE = '/api/mcloud-lingxi/drive/list'
    const DRIVE_SEARCH_ROUTE = '/api/mcloud-lingxi/drive/search'
    const DRIVE_LINK_ROUTE = '/api/mcloud-lingxi/drive/link'
    const DRIVE_PREVIEW_ROUTE = '/api/mcloud-lingxi/drive/preview'
    const DRIVE_CLEANUP_ROUTE = '/api/mcloud-lingxi/drive/chat-attachments'
    const DRIVE_TRASH_ROUTE = '/api/mcloud-lingxi/drive/trash'
    const DRIVE_SHARES_ROUTE = '/api/mcloud-lingxi/drive/shares'
    const DRIVE_ACTION_ROUTE = '/api/mcloud-lingxi/drive/action'
    const DRIVE_UPLOAD_ROUTE = '/api/mcloud-lingxi/drive/upload'
    const DRIVE_UPLOAD_INIT_ROUTE = '/api/mcloud-lingxi/drive/upload/init'
    const DRIVE_UPLOAD_CHUNK_ROUTE = '/api/mcloud-lingxi/drive/upload/chunk'
    const DRIVE_UPLOAD_FINISH_ROUTE = '/api/mcloud-lingxi/drive/upload/finish'
    const DRIVE_UPLOAD_ABORT_ROUTE = '/api/mcloud-lingxi/drive/upload/abort'
    const MAX_BROWSER_UPLOAD_BYTES = 32 * 1024 * 1024
    const MAX_CHUNKED_UPLOAD_BYTES = 512 * 1024 * 1024
    const PANEL_UPLOAD_CHUNK_BYTES = 8 * 1024 * 1024
    const SHARE_PAGE_SIZE = 100
    const DRIVE_PANEL_ID = 'mcloud-drive'
    const PREVIEW_EXT_RE = /\.(png|jpe?g|gif|webp|bmp|txt|md|markdown|json|jsonl|js|mjs|cjs|ts|tsx|jsx|py|css|scss|html|htm|xml|yml|yaml|csv|tsv|log|sh|bash|ps1|bat|ini|conf|cfg|toml|sql|go|rs|java|kt|c|h|cpp|hpp|vue|svelte|gitignore)$/i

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
.mcloud-credits-dot-warn{background:var(--dsw-alias-state-warning-primary,#d97706)}
.mcloud-credits-dot-error{background:var(--dsw-alias-state-error-primary)}
.mcloud-credits-expiry{flex:none;padding:0 5px;border-radius:4px;font-size:10px;line-height:15px;border:1px solid var(--dsw-alias-state-warning-primary,#d97706);color:var(--dsw-alias-state-warning-primary,#d97706)}
.mcloud-credits-expiry-err{border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary)}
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
        modelsRequireOne: '请至少选择一个模型。全选表示不限制。',
        modelsEmpty: '暂无可选模型，请先登录。',
        unit: 'Token',
        tabAccount: '账号',
        tabModels: '模型',
        tabDisplay: '显示',
        tabDrive: '云盘',
        modelsSelected: '已选 {selected} / {total}',
        modelsOnlyEnabled: '仅勾选的模型会出现在 DSH 模型选择器里；全选等于不限制。图片输入只对上游标记为原生多模态的模型开放（与账号元数据一致）。',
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
        driveTitle: '移动云盘工具',
        driveHint: '复用当前移动云盘登录态，把个人云盘能力注册为 DSH Agent 工具（所有模型均可调用）与 /mcloud-ls 命令。',
        driveEnabled: '启用移动云盘 Agent 工具',
        driveEnabledDesc: '开启后注册 mcloud_drive_browse、mcloud_drive_read、mcloud_drive_upload、mcloud_drive_manage、mcloud_drive_share 五个工具；关闭后立刻卸载。',
        driveReadOnly: '只读保护模式',
        driveReadOnlyDesc: '仅允许查询容量、浏览目录、搜索、查分享/回收站与下载/读文本；阻止上传、新建、重命名、移动、复制、创建/取消分享与移入/还原回收站。',
        driveSaved: '云盘工具设置已保存并立即生效。',
        driveCommandsNote: '对话里可输入 /mcloud-ls、/mcloud-ls /路径、/mcloud-ls quota、/mcloud-ls shares 或 /mcloud-ls trash，也可以直接从左侧栏打开「移动云盘」面板。',
        driveOpenPanel: '打开移动云盘浏览面板',
        drivePanelNav: '移动云盘',
        drivePanelTitle: '移动云盘',
        drivePanelSubtitle: '浏览个人云盘文件、上传下载、管理分享外链与回收站',
        driveReadOnlyBadge: '只读保护',
        driveQuotaText: '已用 {used} / {total} · 剩余 {free}',
        driveTabFiles: '全部文件',
        driveTabShares: '我的分享',
        driveTabTrash: '回收站',
        driveRootName: '根目录',
        driveBack: '返回上级',
        driveRefresh: '刷新',
        driveSearchPlaceholder: '搜索当前目录及子目录文件名…',
        driveSearchBtn: '搜索',
        driveSearchClear: '退出搜索',
        driveSearchSummary: '搜索「{query}」找到 {count} 项（扫描 {dirs} 个目录）',
        driveSearchPartial: '已达到搜索上限，结果不完整。请进入更具体的文件夹后重试。',
        driveUploadLarge: '超过面板单文件 32 MB 上限，请用 mcloud_drive_upload 上传。',
        driveUploadEmpty: '不能上传空文件。',
        driveUploadSummary: '已上传 {ok} 个，失败 {failed} 个。',
        driveUploadStopped: '已停止后续上传，当前文件请刷新核对。',
        driveRetryFailed: '重试失败项',
        driveTrashQuestion: '要将「{name}」移入回收站吗？',
        driveTrashConfirm: '确认移入回收站',
        driveCopyFailed: '复制失败，请检查剪贴板权限。',
        driveNewFolder: '新建文件夹',
        driveNewFolderPlaceholder: '输入新文件夹名称',
        driveUpload: '上传文件',
        driveUploading: '上传中 ({current}/{total})…',
        driveSortUpdated: '最近更新',
        driveSortName: '名称',
        driveSortSize: '大小',
        driveColName: '名称',
        driveColSize: '大小',
        driveColUpdated: '修改时间',
        driveColActions: '操作',
        driveEmptyFolder: '当前目录为空。',
        driveEmptySearch: '未找到匹配的文件或文件夹。',
        driveLoadMore: '加载更多',
        driveActOpen: '打开',
        driveActDownload: '下载',
        driveActCopyLink: '直链',
        driveActShare: '分享',
        driveActRename: '重命名',
        driveActTrash: '删除',
        driveActRestore: '还原',
        driveActCancelShare: '取消分享',
        driveActCopy: '复制',
        driveCreateConfirm: '创建',
        driveRenameConfirm: '保存名称',
        driveCancel: '取消',
        driveRenamePrompt: '重命名「{name}」：',
        driveShareTitle: '创建分享链接：{name}',
        driveShareNamePlaceholder: '分享名称（留空使用原文件名）',
        driveShareExpiry: '有效期',
        driveSharePerm: '永久有效',
        driveShareSeven: '7 天',
        driveShareOne: '1 天',
        driveShareEncrypt: '生成 4 位提取码',
        driveShareCreateBtn: '生成分享链接',
        driveShareResultTitle: '分享链接已创建',
        driveShareCodeLabel: '提取码：{code}',
        driveShareSent: '我发出的',
        driveShareReceived: '我收到的',
        driveShareEmpty: '暂无分享记录。',
        driveShareInvalid: '已失效',
        driveShareValid: '有效',
        driveShareStats: '浏览 {views} · 下载 {downloads} · 转存 {saves}',
        driveTrashEmpty: '回收站为空。',
        driveTrashRemain: '剩余 {days} 天',
        driveTrashNote: '移入回收站的文件会保留一段时间，点击「还原」可恢复到原目录。',
        driveCopied: '已复制到剪贴板。',
        driveActionDone: '操作完成。',
        driveNeedSignIn: '尚未登录移动云盘。请先前往「设置 → 移动云盘」登录，或在对话里运行 /mcloud-login。',
        driveLoadingList: '正在加载移动云盘数据…',
        accountsTitle: '多账号池与自动故障转移',
        accountsHint: '添加多个移动云盘账号后，顶部额度条自动汇总可用余额；主账号额度耗尽、限流或失效时自动切换备用账号。',
        accountsFailover: '启用多账号自动故障转移',
        accountsFailoverDesc: '当主账号限流、额度耗尽、令牌失效或正在切模型排队时，在回复输出前自动切换到下一个可用账号。',
        accountsAddTitle: '添加备用账号',
        accountsAddLabelPlaceholder: '备注名（可选，如 备用号）',
        accountsAddTokenPlaceholder: '粘贴备用账号的 Basic 令牌或 Base64',
        accountsAddBtn: '添加令牌账号',
        accountsAddBrowser: '浏览器登录新增账号',
        accountsPrimaryBadge: '主账号',
        accountsDriveDefault: '默认云盘',
        accountsSetDriveDefault: '设为云盘默认',
        accountsUp: '上移',
        accountsDown: '下移',
        accountsEnable: '启用',
        accountsDisable: '停用',
        accountsDisabledBadge: '已停用',
        accountsRemove: '移除',
        accountsAdded: '备用账号已添加到账号池。',
        accountsUpdated: '账号池设置已更新。',
        accountsRemoved: '已移除该备用账号并清除其保存的令牌。',
        expiryExpiring: '剩 {days} 天过期',
        expiryExpired: '已过期',
        expiryOk: '有效剩 {days} 天',
        expiryWarnBanner: '令牌即将过期（剩余约 {days} 天），建议尽快重新登录或更新令牌。',
        expiryExpiredBanner: '令牌已过期，请重新登录或粘贴新的 Basic 令牌。',
        chatOptionsTitle: '灵犀对话选项',
        webSearchLabel: '默认开启联网搜索',
        webSearchDesc: '开启后灵犀每轮对话附带联网搜索；纯写代码或本地分析时关闭可减少外部搜索噪声。',
        chatSaved: '对话选项已保存，下一轮生效。',
        driveWhitelistLabel: 'Agent 允许访问的云盘目录白名单',
        driveWhitelistPlaceholder: '每行一个云盘绝对路径，例如：/AI空间 或 /DSH工作区（留空表示不限制）',
        driveWhitelistHint: '填写后，5 个云盘 Agent 工具仅可访问白名单目录及其子目录，禁止跨目录与回收站还原操作。',
        driveCleanupTitle: '清理灵犀对话临时附件',
        driveCleanupHint: '扫描并清理 /AI空间/AI助手/对话文件 中的历史对话附件（仅移入回收站，可还原）。',
        driveCleanupAll: '全部历史附件',
        driveCleanupWeek: '7 天前的附件',
        driveCleanupMonth: '30 天前的附件',
        driveCleanupScan: '扫描预览',
        driveCleanupRun: '移入回收站',
        driveCleanupConfirm: '确认将这 {count} 个临时附件（{size}）移入回收站吗？',
        driveCleanupEmpty: '当前条件下没有需要清理的对话临时附件。',
        driveCleanupSummary: '共 {total} 个文件（{totalSize}），符合清理条件 {matched} 个（{matchedSize}）。',
        driveCleanupDone: '已将 {count} 个临时附件移入回收站。',
        driveActPreview: '预览',
        driveActRefChat: '引用',
        driveActMove: '移动',
        driveActCopyTo: '复制到',
        driveRefCopied: '已复制云盘文件引用，粘贴到灵犀对话即可免重复上传直接提问。',
        drivePreviewTitle: '文件预览：{name}',
        drivePreviewLoading: '正在加载预览…',
        drivePreviewTruncated: '内容较长，仅展示前段文本，完整内容请下载查看。',
        drivePreviewClose: '关闭预览',
        driveBatchSelected: '已选 {count} 项',
        driveBatchShare: '批量分享',
        driveBatchTrash: '批量删除',
        driveBatchClear: '取消选择',
        driveMoveTitle: '移动 {count} 项到目标目录',
        driveCopyTitle: '复制 {count} 项到目标目录',
        driveDestPlaceholder: '输入目标目录路径，如 /文档',
        driveDestRoot: '根目录 /',
        driveDestParent: '上级目录',
        driveMoveConfirm: '确认移动',
        driveCopyConfirm: '确认复制',
        driveTrashBatchQuestion: '要将选中的 {count} 个项目移入回收站吗？',
        driveDropHint: '松开鼠标即可上传文件到当前目录（支持最大 512 MB 分片上传）',
        driveUploadChunking: '分片上传 {name} ({percent}%)…',
        driveUploadRapid: '（含 {count} 个秒传）',
        driveUploadTooBigChunked: '超过面板单文件 512 MB 上限，请让 AI 调用 mcloud_drive_upload 上传。',
        driveAccountSwitch: '当前云盘账号',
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
        modelsRequireOne: 'Choose at least one model. Select all for no limit.',
        modelsEmpty: 'No models available yet. Sign in first.',
        unit: 'Token',
        tabAccount: 'Account',
        tabModels: 'Models',
        tabDisplay: 'Display',
        tabDrive: 'Drive',
        modelsSelected: '{selected} / {total} selected',
        modelsOnlyEnabled: 'Only checked models appear in the DSH model picker; select all means no limit. Image input is offered only for models the account marks as native multimodal.',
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
        driveTitle: 'Cloud Drive Tools',
        driveHint: 'Reuses the current China Mobile Cloud sign-in to expose personal cloud drive tools (callable by any model in DSH) and the /mcloud-ls command.',
        driveEnabled: 'Enable Cloud Drive agent tools',
        driveEnabledDesc: 'Registers mcloud_drive_browse, mcloud_drive_read, mcloud_drive_upload, mcloud_drive_manage, and mcloud_drive_share; unregisters them immediately when turned off.',
        driveReadOnly: 'Read-only protection',
        driveReadOnlyDesc: 'Allows quota checks, directory listing, search, shares/recycle-bin listing, and downloads/text reads only; blocks uploads, mkdir, rename, move, copy, share creation/cancellation, and trash/restore.',
        driveSaved: 'Cloud Drive settings saved and applied immediately.',
        driveCommandsNote: 'Run /mcloud-ls, /mcloud-ls /path, /mcloud-ls quota, /mcloud-ls shares, or /mcloud-ls trash in chat, or open the Mobile Cloud panel from the sidebar.',
        driveOpenPanel: 'Open Cloud Drive Panel',
        drivePanelNav: 'Mobile Cloud',
        drivePanelTitle: 'China Mobile Cloud Drive',
        drivePanelSubtitle: 'Browse personal cloud files, upload/download, and manage share links & recycle bin',
        driveReadOnlyBadge: 'Read-only',
        driveQuotaText: 'Used {used} / {total} · Free {free}',
        driveTabFiles: 'Files',
        driveTabShares: 'My Shares',
        driveTabTrash: 'Recycle Bin',
        driveRootName: 'Root',
        driveBack: 'Up',
        driveRefresh: 'Refresh',
        driveSearchPlaceholder: 'Search filenames under current folder…',
        driveSearchBtn: 'Search',
        driveSearchClear: 'Clear',
        driveSearchSummary: 'Search "{query}": {count} match(es) ({dirs} folders scanned)',
        driveSearchPartial: 'Search limit reached. Results are incomplete. Try a more specific folder.',
        driveUploadLarge: 'Exceeds the 32 MB panel limit. Use mcloud_drive_upload instead.',
        driveUploadEmpty: 'Empty files cannot be uploaded.',
        driveUploadSummary: 'Uploaded: {ok}. Failed: {failed}.',
        driveUploadStopped: 'Stopped the queue. Refresh to check the current file.',
        driveRetryFailed: 'Retry failed files',
        driveTrashQuestion: 'Move “{name}” to the recycle bin?',
        driveTrashConfirm: 'Move to recycle bin',
        driveCopyFailed: 'Copy failed. Check clipboard permissions.',
        driveNewFolder: 'New Folder',
        driveNewFolderPlaceholder: 'Enter new folder name',
        driveUpload: 'Upload',
        driveUploading: 'Uploading ({current}/{total})…',
        driveSortUpdated: 'Updated',
        driveSortName: 'Name',
        driveSortSize: 'Size',
        driveColName: 'Name',
        driveColSize: 'Size',
        driveColUpdated: 'Updated',
        driveColActions: 'Actions',
        driveEmptyFolder: 'This folder is empty.',
        driveEmptySearch: 'No matching files or folders found.',
        driveLoadMore: 'Load more',
        driveActOpen: 'Open',
        driveActDownload: 'Download',
        driveActCopyLink: 'Link',
        driveActShare: 'Share',
        driveActRename: 'Rename',
        driveActTrash: 'Trash',
        driveActRestore: 'Restore',
        driveActCancelShare: 'Revoke',
        driveActCopy: 'Copy',
        driveCreateConfirm: 'Create',
        driveRenameConfirm: 'Save name',
        driveCancel: 'Cancel',
        driveRenamePrompt: 'Rename "{name}":',
        driveShareTitle: 'Create share link: {name}',
        driveShareNamePlaceholder: 'Share title (optional)',
        driveShareExpiry: 'Expires',
        driveSharePerm: 'Never',
        driveShareSeven: '7 days',
        driveShareOne: '1 day',
        driveShareEncrypt: 'Require 4-char extract code',
        driveShareCreateBtn: 'Create link',
        driveShareResultTitle: 'Share link created',
        driveShareCodeLabel: 'Code: {code}',
        driveShareSent: 'Sent',
        driveShareReceived: 'Received',
        driveShareEmpty: 'No share links yet.',
        driveShareInvalid: 'Expired',
        driveShareValid: 'Active',
        driveShareStats: '{views} views · {downloads} downloads · {saves} saves',
        driveTrashEmpty: 'Recycle bin is empty.',
        driveTrashRemain: '{days}d left',
        driveTrashNote: 'Trashed items stay here temporarily; click Restore to return them to their original folder.',
        driveCopied: 'Copied to clipboard.',
        driveActionDone: 'Done.',
        driveNeedSignIn: 'Not signed in to China Mobile Cloud. Sign in under Settings → Mobile Cloud or run /mcloud-login.',
        driveLoadingList: 'Loading cloud drive…',
        accountsTitle: 'Account Pool & Auto-Failover',
        accountsHint: 'Add multiple China Mobile Cloud accounts to aggregate credits and automatically fail over when the primary account is exhausted, rate-limited, or expired.',
        accountsFailover: 'Enable automatic failover across accounts',
        accountsFailoverDesc: 'Before any reply output starts, automatically switch to the next healthy enabled account on rate limit, exhaustion, auth error, or switch congestion.',
        accountsAddTitle: 'Add backup account',
        accountsAddLabelPlaceholder: 'Label (optional, e.g. Backup)',
        accountsAddTokenPlaceholder: 'Paste Basic token or base64 payload',
        accountsAddBtn: 'Add token account',
        accountsAddBrowser: 'Add via browser sign-in',
        accountsPrimaryBadge: 'Primary',
        accountsDriveDefault: 'Default Drive',
        accountsSetDriveDefault: 'Set Drive default',
        accountsUp: 'Up',
        accountsDown: 'Down',
        accountsEnable: 'Enable',
        accountsDisable: 'Disable',
        accountsDisabledBadge: 'Disabled',
        accountsRemove: 'Remove',
        accountsAdded: 'Backup account added to pool.',
        accountsUpdated: 'Account pool updated.',
        accountsRemoved: 'Backup account removed and its saved token cleared.',
        expiryExpiring: '{days}d left',
        expiryExpired: 'Expired',
        expiryOk: '{days}d left',
        expiryWarnBanner: 'Token expires soon (~{days} day(s) left). Sign in again or paste a fresh token.',
        expiryExpiredBanner: 'Token has expired. Please sign in again or paste a fresh Basic token.',
        chatOptionsTitle: 'Lingxi Chat Options',
        webSearchLabel: 'Enable web search by default',
        webSearchDesc: 'Include live web search on Lingxi chat turns; turn off for cleaner offline coding or local analysis.',
        chatSaved: 'Chat options saved for the next turn.',
        driveWhitelistLabel: 'Allowed Cloud Drive directories for Agent tools',
        driveWhitelistPlaceholder: 'One absolute cloud path per line, e.g. /AI空间 or /DSH工作区 (empty = unrestricted)',
        driveWhitelistHint: 'Restricts all 5 drive agent tools to these folders and their subfolders, blocking outside paths and recycle-bin restores.',
        driveCleanupTitle: 'Clean Up Temporary Chat Attachments',
        driveCleanupHint: 'Scan and move old auto-uploaded chat files under /AI空间/AI助手/对话文件 to the recycle bin (recoverable).',
        driveCleanupAll: 'All chat attachments',
        driveCleanupWeek: 'Older than 7 days',
        driveCleanupMonth: 'Older than 30 days',
        driveCleanupScan: 'Scan preview',
        driveCleanupRun: 'Move to recycle bin',
        driveCleanupConfirm: 'Move {count} temporary chat file(s) ({size}) to the recycle bin?',
        driveCleanupEmpty: 'No matching temporary chat attachments found.',
        driveCleanupSummary: '{total} file(s) ({totalSize}) total; {matched} matched ({matchedSize}).',
        driveCleanupDone: 'Moved {count} temporary attachment(s) to the recycle bin.',
        driveActPreview: 'Preview',
        driveActRefChat: 'Ref',
        driveActMove: 'Move',
        driveActCopyTo: 'Copy to',
        driveRefCopied: 'Cloud file reference copied. Paste it into Lingxi chat to ask without re-uploading.',
        drivePreviewTitle: 'Preview: {name}',
        drivePreviewLoading: 'Loading preview…',
        drivePreviewTruncated: 'Showing the beginning of a large file. Download to view the full content.',
        drivePreviewClose: 'Close preview',
        driveBatchSelected: '{count} selected',
        driveBatchShare: 'Share selected',
        driveBatchTrash: 'Trash selected',
        driveBatchClear: 'Clear',
        driveMoveTitle: 'Move {count} item(s) to folder',
        driveCopyTitle: 'Copy {count} item(s) to folder',
        driveDestPlaceholder: 'Destination cloud path, e.g. /Docs',
        driveDestRoot: 'Root /',
        driveDestParent: 'Parent',
        driveMoveConfirm: 'Confirm move',
        driveCopyConfirm: 'Confirm copy',
        driveTrashBatchQuestion: 'Move {count} selected item(s) to the recycle bin?',
        driveDropHint: 'Drop files here to upload to the current folder (up to 512 MB chunked upload)',
        driveUploadChunking: 'Chunking {name} ({percent}%)…',
        driveUploadRapid: '({count} rapid)',
        driveUploadTooBigChunked: 'Exceeds the 512 MB panel limit. Use mcloud_drive_upload instead.',
        driveAccountSwitch: 'Active Drive account',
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
        const expiry = account.expiry || null
        return {
          key: `${account.id || account.label || 'account'}:${index}`,
          label: account.label || account.id || account.account || `#${index + 1}`,
          balance: Number.isFinite(Number(balance)) ? Number(balance) : null,
          exhausted: Number(balance) <= 0,
          enabled: account.enabled !== false,
          expiryStatus: expiry?.status || 'unknown',
          remainingDays: expiry?.remainingDays ?? null,
          error: Boolean(account.creditsError) || expiry?.status === 'expired',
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
     * When the host supplies `useDocumentPortal`, the popover portals to
     * `document.body` so composer overflow/containment never clips it; older
     * hosts without that hook fall back to inline fixed positioning with
     * offset-parent compensation.
     */
    function CreditDock(props) {
      const { t, zone } = props
      const Portal = typeof props.useDocumentPortal === 'function' ? props.useDocumentPortal() : null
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
      const hasExpiryWarn = (Number(data?.expiringCount) || 0) > 0 || (Number(data?.expiredCount) || 0) > 0
      const amount = available
        ? `${formatCreditAmount(data.credits?.balance ?? accounts.filter((a) => a.enabled).reduce((total, account) => total + (account.balance || 0), 0))} ${t('unit')}${hasExpiryWarn ? ' ⚠' : ''}`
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
            className: `mcloud-credits-dot ${!account.enabled ? '' : account.error ? 'mcloud-credits-dot-error' : account.expiryStatus === 'expiring' ? 'mcloud-credits-dot-warn' : account.balance !== null ? 'mcloud-credits-dot-ok' : ''}`,
            'aria-hidden': true,
          }),
          h('span', { className: 'mcloud-credits-name', title: account.label }, account.label),
          account.expiryStatus === 'expired'
            ? h('span', { className: 'mcloud-credits-expiry mcloud-credits-expiry-err' }, t('expiryExpired'))
            : account.expiryStatus === 'expiring'
              ? h('span', { className: 'mcloud-credits-expiry' }, fill(t('expiryExpiring'), { days: account.remainingDays ?? 1 }))
              : null,
          !account.enabled
            ? h('span', { className: 'mcloud-credits-expiry' }, t('accountsDisabledBadge'))
            : h('span', {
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
          panel && Portal ? h(Portal, null, panel) : panel))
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
      const [driveDraft, setDriveDraft] = React.useState({ enabled: true, readOnly: false, allowedPathsText: '' })
      const [chatDraft, setChatDraft] = React.useState({ webSearchEnabled: true, autoFailover: true })
      const [newAccountLabel, setNewAccountLabel] = React.useState('')
      const [newAccountToken, setNewAccountToken] = React.useState('')
      const [cleanupDays, setCleanupDays] = React.useState(0)
      const [cleanupSummary, setCleanupSummary] = React.useState(null)
      const [cleanupConfirm, setCleanupConfirm] = React.useState(false)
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
          setDriveDraft({
            enabled: next.drive?.enabled !== false,
            readOnly: next.drive?.readOnly === true,
            allowedPathsText: Array.isArray(next.drive?.allowedPaths) ? next.drive.allowedPaths.join('\n') : '',
          })
          setChatDraft({
            webSearchEnabled: next.chat?.webSearchEnabled !== false,
            autoFailover: next.chat?.autoFailover !== false,
          })
          const list = Array.isArray(next.models) ? next.models : []
          const enabledIds = list.filter((model) => model.enabled !== false).map((model) => model.id)
          setModelDraft(enabledIds)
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

      const saveDrive = React.useCallback(async () => {
        setSettingsBusy('drive')
        setSettingsMessage(null)
        try {
          const allowedPaths = String(driveDraft.allowedPathsText || '')
            .split(/[\r\n,，;；]+/)
            .map((entry) => entry.trim())
            .filter(Boolean)
          const result = await postJson(DRIVE_ROUTE, {
            enabled: driveDraft.enabled === true,
            readOnly: driveDraft.readOnly === true,
            allowedPaths,
          })
          const savedDrive = result.drive || { ...driveDraft, allowedPaths }
          setDriveDraft({
            enabled: savedDrive.enabled !== false,
            readOnly: savedDrive.readOnly === true,
            allowedPathsText: Array.isArray(savedDrive.allowedPaths) ? savedDrive.allowedPaths.join('\n') : '',
          })
          setStatusData((current) => ({ ...current, drive: savedDrive, writable: result.writable }))
          setSettingsMessage({ kind: 'ok', text: t('driveSaved') })
        } catch (reason) {
          setSettingsMessage({ kind: 'error', text: fill(t('saveFailed'), { reason: dockErrorMessage(reason) }) })
        } finally {
          setSettingsBusy('')
        }
      }, [driveDraft, postJson, t])

      const saveChatOptions = React.useCallback(async (patch = null) => {
        const body = patch || { webSearchEnabled: chatDraft.webSearchEnabled === true, autoFailover: chatDraft.autoFailover === true }
        setSettingsBusy('chat')
        setSettingsMessage(null)
        try {
          const result = await postJson(CHAT_PREFS_ROUTE, body)
          const nextChat = result.chat || { ...chatDraft, ...body }
          setChatDraft({
            webSearchEnabled: nextChat.webSearchEnabled !== false,
            autoFailover: nextChat.autoFailover !== false,
          })
          setStatusData((current) => ({ ...current, chat: nextChat, writable: result.writable }))
          setSettingsMessage({ kind: 'ok', text: t('chatSaved') })
        } catch (reason) {
          setSettingsMessage({ kind: 'error', text: fill(t('saveFailed'), { reason: dockErrorMessage(reason) }) })
        } finally {
          setSettingsBusy('')
        }
      }, [chatDraft, postJson, t])

      const runPoolAction = React.useCallback(async (payload, okKey = 'accountsUpdated') => {
        setSettingsBusy('accounts')
        setSettingsMessage(null)
        try {
          const result = await postJson(ACCOUNTS_ROUTE, payload)
          if (result.status) {
            setStatusData(result.status)
            if (result.status.chat) {
              setChatDraft({
                webSearchEnabled: result.status.chat.webSearchEnabled !== false,
                autoFailover: result.status.chat.autoFailover !== false,
              })
            }
          } else {
            await readStatus()
          }
          setSettingsMessage({ kind: 'ok', text: t(okKey) })
          return result
        } catch (reason) {
          setSettingsMessage({ kind: 'error', text: fill(t('saveFailed'), { reason: dockErrorMessage(reason) }) })
          return null
        } finally {
          setSettingsBusy('')
        }
      }, [postJson, readStatus, t])

      const addBackupAccount = React.useCallback(async () => {
        const token = newAccountToken.trim()
        if (!token) {
          setSettingsMessage({ kind: 'error', text: t('emptyToken') })
          return
        }
        const ok = await runPoolAction({ op: 'add', label: newAccountLabel.trim(), token }, 'accountsAdded')
        if (ok) {
          setNewAccountLabel('')
          setNewAccountToken('')
        }
      }, [newAccountLabel, newAccountToken, runPoolAction, t])

      const scanChatAttachments = React.useCallback(async () => {
        setSettingsBusy('cleanup')
        setSettingsMessage(null)
        setCleanupConfirm(false)
        try {
          const response = await fetch(`${DRIVE_CLEANUP_ROUTE}?olderThanDays=${encodeURIComponent(String(cleanupDays))}`, { credentials: 'same-origin' })
          const body = await response.json().catch(() => ({}))
          if (!response.ok) throw new Error(dockErrorMessage({ status: response.status }, body))
          setCleanupSummary(body)
        } catch (reason) {
          setSettingsMessage({ kind: 'error', text: fill(t('readFailed'), { reason: dockErrorMessage(reason) }) })
        } finally {
          setSettingsBusy('')
        }
      }, [cleanupDays, t])

      const runChatCleanup = React.useCallback(async () => {
        setSettingsBusy('cleanup')
        setSettingsMessage(null)
        try {
          const res = await postJson(DRIVE_CLEANUP_ROUTE, { olderThanDays: cleanupDays })
          setCleanupSummary(res)
          setCleanupConfirm(false)
          setSettingsMessage({ kind: 'ok', text: fill(t('driveCleanupDone'), { count: res.trashedIds?.length || 0 }) })
        } catch (reason) {
          setSettingsMessage({ kind: 'error', text: fill(t('saveFailed'), { reason: dockErrorMessage(reason) }) })
        } finally {
          setSettingsBusy('')
        }
      }, [cleanupDays, postJson, t])

      const saveModels = React.useCallback(async () => {
        if (!modelDraft.length) return
        setSettingsBusy('models')
        setSettingsMessage(null)
        try {
          const total = (statusData?.models || []).length
          // An empty array means "every model" upstream, so send [] only when
          // every model is literally selected; [] is never the empty selection.
          const allSelected = total > 0 && modelDraft.length === total
          const result = await postJson(ENABLED_MODELS_ROUTE, { enabledModels: allSelected ? [] : modelDraft })
          setStatusData((current) => ({
            ...current,
            models: (current?.models || []).map((model) => ({ ...model, enabled: modelDraft.includes(model.id) })),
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
      const signInWithBrowser = React.useCallback(async (extra = null) => {
        setBusy(true)
        setMessage({ kind: 'info', text: t('browserOpening') })
        try {
          const started = await fetch(SIGN_IN_ROUTE, {
            method: 'POST',
            credentials: 'include',
            ...(extra ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(extra) } : {}),
          })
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

      const primaryExpiry = statusData?.expiry || null
      const expiryBanner = primaryExpiry?.status === 'expired'
        ? h('p', { className: 'mcloud-error', role: 'alert' }, t('expiryExpiredBanner'))
        : primaryExpiry?.status === 'expiring'
          ? h('p', { className: 'mcloud-warn-banner', role: 'status' }, fill(t('expiryWarnBanner'), { days: primaryExpiry.remainingDays ?? 1 }))
          : null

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
      const driveSettings = h(React.Fragment, null,
        h('section', { className: 'mcloud-panel mcloud-credits-settings', 'aria-label': t('driveTitle') },
          h('div', { className: 'mcloud-settings-head' },
            h('div', { className: 'mcloud-settings-heading' },
              h('h3', { className: 'mcloud-credits-settings-title' }, t('driveTitle')),
              h('p', { className: 'mcloud-hint' }, t('driveHint'))),
            !writable ? h('span', { className: 'mcloud-readonly' }, t('displayNotWritable')) : null),
          h('div', { className: 'mcloud-display-list' },
            h('label', { className: 'mcloud-display-row' },
              h('input', {
                type: 'checkbox',
                checked: driveDraft.enabled,
                disabled: !writable || settingsBusy === 'drive',
                onChange: (event) => setDriveDraft((value) => ({ ...value, enabled: event.target.checked })),
              }),
              h('span', { className: 'mcloud-display-text' },
                h('span', { className: 'mcloud-display-label' }, t('driveEnabled')),
                h('span', { className: 'mcloud-display-desc' }, t('driveEnabledDesc')))),
            h('label', { className: 'mcloud-display-row' },
              h('input', {
                type: 'checkbox',
                checked: driveDraft.readOnly,
                disabled: !writable || !driveDraft.enabled || settingsBusy === 'drive',
                onChange: (event) => setDriveDraft((value) => ({ ...value, readOnly: event.target.checked })),
              }),
              h('span', { className: 'mcloud-display-text' },
                h('span', { className: 'mcloud-display-label' }, t('driveReadOnly')),
                h('span', { className: 'mcloud-display-desc' }, t('driveReadOnlyDesc'))))),
          h('div', { className: 'mcloud-field-stack' },
            h('label', { className: 'mcloud-label', htmlFor: 'mcloud-drive-whitelist' }, t('driveWhitelistLabel')),
            h('textarea', {
              id: 'mcloud-drive-whitelist',
              className: 'mcloud-textarea',
              rows: 3,
              value: driveDraft.allowedPathsText,
              placeholder: t('driveWhitelistPlaceholder'),
              disabled: !writable || !driveDraft.enabled || settingsBusy === 'drive',
              onChange: (event) => setDriveDraft((value) => ({ ...value, allowedPathsText: event.target.value })),
            }),
            h('p', { className: 'mcloud-hint' }, t('driveWhitelistHint'))),
          h('p', { className: 'mcloud-hint' }, t('driveCommandsNote')),
          h('div', { className: 'mcloud-actions mcloud-actions-end' },
            typeof props.openDrivePanel === 'function'
              ? h('button', {
                type: 'button',
                className: 'mcloud-button',
                onClick: () => props.openDrivePanel(),
              }, t('driveOpenPanel'))
              : null,
            h('button', {
              type: 'button',
              className: 'mcloud-button mcloud-button-primary',
              disabled: !writable || settingsBusy === 'drive',
              onClick: () => void saveDrive(),
            }, settingsBusy === 'drive' ? t('saving') : t('save')))),
        h('section', { className: 'mcloud-panel mcloud-credits-settings', 'aria-label': t('driveCleanupTitle') },
          h('div', { className: 'mcloud-settings-heading' },
            h('h3', { className: 'mcloud-credits-settings-title' }, t('driveCleanupTitle')),
            h('p', { className: 'mcloud-hint' }, t('driveCleanupHint'))),
          h('div', { className: 'mcloud-actions', style: { flexWrap: 'wrap', alignItems: 'center' } },
            h('select', {
              className: 'mcloud-select',
              value: String(cleanupDays),
              disabled: settingsBusy === 'cleanup',
              onChange: (event) => { setCleanupDays(Number(event.target.value) || 0); setCleanupSummary(null); setCleanupConfirm(false) },
            },
            h('option', { value: '0' }, t('driveCleanupAll')),
            h('option', { value: '7' }, t('driveCleanupWeek')),
            h('option', { value: '30' }, t('driveCleanupMonth'))),
            h('button', {
              type: 'button',
              className: 'mcloud-button',
              disabled: settingsBusy === 'cleanup',
              onClick: () => void scanChatAttachments(),
            }, t('driveCleanupScan')),
            cleanupSummary && cleanupSummary.matchedCount > 0 && !cleanupConfirm
              ? h('button', {
                type: 'button',
                className: 'mcloud-button mcloud-button-danger',
                disabled: settingsBusy === 'cleanup' || driveDraft.readOnly,
                onClick: () => setCleanupConfirm(true),
              }, t('driveCleanupRun'))
              : null),
          cleanupSummary
            ? h('p', { className: 'mcloud-hint' },
              cleanupSummary.matchedCount === 0
                ? t('driveCleanupEmpty')
                : fill(t('driveCleanupSummary'), {
                  total: cleanupSummary.totalCount,
                  totalSize: cleanupSummary.totalText,
                  matched: cleanupSummary.matchedCount,
                  matchedSize: cleanupSummary.matchedText,
                }))
            : null,
          cleanupConfirm && cleanupSummary && cleanupSummary.matchedCount > 0
            ? h('div', { className: 'mcloud-confirm-row', role: 'alert' },
              h('span', { className: 'mcloud-hint', style: { color: 'var(--dsw-alias-label-primary)' } },
                fill(t('driveCleanupConfirm'), { count: cleanupSummary.matchedCount, size: cleanupSummary.matchedText })),
              h('button', {
                type: 'button',
                className: 'mcloud-button',
                disabled: settingsBusy === 'cleanup',
                onClick: () => setCleanupConfirm(false),
              }, t('driveCancel')),
              h('button', {
                type: 'button',
                className: 'mcloud-button mcloud-button-danger',
                disabled: settingsBusy === 'cleanup' || driveDraft.readOnly,
                onClick: () => void runChatCleanup(),
              }, t('driveTrashConfirm')))
            : null))
      const selectedCount = modelDraft.filter((id) => models.some((model) => model.id === id)).length
      const modelSettings = h('section', { className: 'mcloud-panel mcloud-credits-settings', 'aria-label': t('modelsTitle') },
        h('div', { className: 'mcloud-models-head' },
          h('div', { className: 'mcloud-settings-heading' },
            h('h3', { className: 'mcloud-credits-settings-title' }, t('modelsTitle')),
            h('p', { className: 'mcloud-hint' }, t('modelsOnlyEnabled'))),
          h('span', { className: 'mcloud-models-count' }, fill(t('modelsSelected'), { selected: selectedCount, total: models.length }))),
        !writable ? h('p', { className: 'mcloud-hint' }, t('modelsNotWritable')) : null,
        models.length > 0 && !selectedCount ? h('p', { className: 'mcloud-error', role: 'alert' }, t('modelsRequireOne')) : null,
        models.length
          ? h('div', { className: 'mcloud-model-list' }, models.map((model) => h('label', { key: model.id, className: 'mcloud-model-row' },
            h('input', {
              type: 'checkbox',
              checked: modelDraft.includes(model.id),
              disabled: !writable || settingsBusy === 'models',
              onChange: (event) => {
                const checked = event.target.checked
                setModelDraft((value) => (checked
                  ? Array.from(new Set([...value, model.id]))
                  : value.filter((id) => id !== model.id)))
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
            onClick: () => setModelDraft(models.map((entry) => entry.id)),
          }, t('modelsAllSelect')),
          h('button', {
            type: 'button',
            className: 'mcloud-button mcloud-button-primary',
            disabled: !writable || selectedCount === 0 || settingsBusy === 'models',
            onClick: () => void saveModels(),
          }, settingsBusy === 'models' ? t('saving') : t('modelsSave'))))

      const tabBar = h('div', { className: 'mcloud-tabs', role: 'tablist' },
        h('button', { type: 'button', role: 'tab', 'aria-selected': activeTab === 'account', className: `mcloud-tab${activeTab === 'account' ? ' mcloud-tab-active' : ''}`, onClick: () => setActiveTab('account') }, t('tabAccount')),
        h('button', { type: 'button', role: 'tab', 'aria-selected': activeTab === 'models', className: `mcloud-tab${activeTab === 'models' ? ' mcloud-tab-active' : ''}`, onClick: () => setActiveTab('models') }, t('tabModels')),
        h('button', { type: 'button', role: 'tab', 'aria-selected': activeTab === 'drive', className: `mcloud-tab${activeTab === 'drive' ? ' mcloud-tab-active' : ''}`, onClick: () => setActiveTab('drive') }, t('tabDrive')),
        h('button', { type: 'button', role: 'tab', 'aria-selected': activeTab === 'display', className: `mcloud-tab${activeTab === 'display' ? ' mcloud-tab-active' : ''}`, onClick: () => setActiveTab('display') }, t('tabDisplay')))

      const chatOptionsPanel = h('section', { className: 'mcloud-panel mcloud-credits-settings', 'aria-label': t('chatOptionsTitle') },
        h('h3', { className: 'mcloud-credits-settings-title' }, t('chatOptionsTitle')),
        h('div', { className: 'mcloud-display-list' },
          h('label', { className: 'mcloud-display-row' },
            h('input', {
              type: 'checkbox',
              checked: chatDraft.webSearchEnabled,
              disabled: !writable || settingsBusy === 'chat',
              onChange: (event) => setChatDraft((value) => ({ ...value, webSearchEnabled: event.target.checked })),
            }),
            h('span', { className: 'mcloud-display-text' },
              h('span', { className: 'mcloud-display-label' }, t('webSearchLabel')),
              h('span', { className: 'mcloud-display-desc' }, t('webSearchDesc'))))),
        h('div', { className: 'mcloud-actions mcloud-actions-end' },
          h('button', {
            type: 'button',
            className: 'mcloud-button mcloud-button-primary',
            disabled: !writable || settingsBusy === 'chat',
            onClick: () => void saveChatOptions({ webSearchEnabled: chatDraft.webSearchEnabled }),
          }, settingsBusy === 'chat' ? t('saving') : t('save'))))

      const poolAccounts = Array.isArray(statusData?.accounts) ? statusData.accounts : []
      const moveAccountPriority = (index, delta) => {
        const target = index + delta
        if (target < 0 || target >= poolAccounts.length) return
        const ids = poolAccounts.map((a) => a.id)
        const [moved] = ids.splice(index, 1)
        ids.splice(target, 0, moved)
        void runPoolAction({ op: 'reorder', ids }, 'accountsUpdated')
      }
      const accountPoolPanel = h('section', { className: 'mcloud-panel mcloud-credits-settings', 'aria-label': t('accountsTitle') },
        h('div', { className: 'mcloud-settings-heading' },
          h('h3', { className: 'mcloud-credits-settings-title' }, t('accountsTitle')),
          h('p', { className: 'mcloud-hint' }, t('accountsHint'))),
        h('div', { className: 'mcloud-display-list' },
          h('label', { className: 'mcloud-display-row' },
            h('input', {
              type: 'checkbox',
              checked: chatDraft.autoFailover,
              disabled: !writable || settingsBusy === 'accounts' || settingsBusy === 'chat',
              onChange: (event) => {
                const checked = event.target.checked
                setChatDraft((value) => ({ ...value, autoFailover: checked }))
                void runPoolAction({ op: 'set_failover', enabled: checked }, 'accountsUpdated')
              },
            }),
            h('span', { className: 'mcloud-display-text' },
              h('span', { className: 'mcloud-display-label' }, t('accountsFailover')),
              h('span', { className: 'mcloud-display-desc' }, t('accountsFailoverDesc'))))),
        poolAccounts.length > 0
          ? h('div', { className: 'mcloud-pool-list' }, poolAccounts.map((acc, index) => h('div', { key: acc.id, className: 'mcloud-pool-row' },
            h('div', { className: 'mcloud-pool-info' },
              h('div', { className: 'mcloud-pool-head' },
                h('span', { className: 'mcloud-model-name' }, acc.label || acc.masked || acc.id),
                acc.isPrimary ? h('span', { className: 'mcloud-tag' }, t('accountsPrimaryBadge')) : null,
                acc.isDriveDefault ? h('span', { className: 'mcloud-tag mcloud-tag-ok' }, t('accountsDriveDefault')) : null,
                !acc.enabled ? h('span', { className: 'mcloud-tag' }, t('accountsDisabledBadge')) : null,
                acc.expiry?.status === 'expired'
                  ? h('span', { className: 'mcloud-tag mcloud-tag-err' }, t('expiryExpired'))
                  : acc.expiry?.status === 'expiring'
                    ? h('span', { className: 'mcloud-tag mcloud-tag-warn' }, fill(t('expiryExpiring'), { days: acc.expiry.remainingDays ?? 1 }))
                    : acc.expiry?.remainingDays
                      ? h('span', { className: 'mcloud-tag' }, fill(t('expiryOk'), { days: acc.expiry.remainingDays }))
                      : null),
              h('div', { className: 'mcloud-hint' },
                [acc.masked && acc.masked !== acc.label ? acc.masked : '',
                  acc.credits ? `${formatCreditAmount(acc.credits.balance)} ${t('unit')}` : (acc.creditsError || '')].filter(Boolean).join(' · '))),
            h('div', { className: 'mcloud-pool-actions' },
              poolAccounts.length > 1 ? h('button', { type: 'button', className: 'mcloud-button mcloud-button-sm', disabled: !writable || settingsBusy === 'accounts' || index === 0, onClick: () => moveAccountPriority(index, -1) }, t('accountsUp')) : null,
              poolAccounts.length > 1 ? h('button', { type: 'button', className: 'mcloud-button mcloud-button-sm', disabled: !writable || settingsBusy === 'accounts' || index === poolAccounts.length - 1, onClick: () => moveAccountPriority(index, 1) }, t('accountsDown')) : null,
              !acc.isDriveDefault ? h('button', { type: 'button', className: 'mcloud-button mcloud-button-sm', disabled: !writable || settingsBusy === 'accounts', onClick: () => void runPoolAction({ op: 'set_drive_default', id: acc.id }, 'accountsUpdated') }, t('accountsSetDriveDefault')) : null,
              h('button', { type: 'button', className: 'mcloud-button mcloud-button-sm', disabled: !writable || settingsBusy === 'accounts', onClick: () => void runPoolAction({ op: 'update', id: acc.id, enabled: !acc.enabled }, 'accountsUpdated') }, acc.enabled ? t('accountsDisable') : t('accountsEnable')),
              !acc.isPrimary ? h('button', { type: 'button', className: 'mcloud-button mcloud-button-sm mcloud-button-danger', disabled: !writable || settingsBusy === 'accounts', onClick: () => void runPoolAction({ op: 'remove', id: acc.id }, 'accountsRemoved') }, t('accountsRemove')) : null))))
          : null,
        h('div', { className: 'mcloud-pool-add' },
          h('span', { className: 'mcloud-label' }, t('accountsAddTitle')),
          h('div', { className: 'mcloud-pool-add-row' },
            h('input', {
              className: 'mcloud-input',
              type: 'text',
              value: newAccountLabel,
              placeholder: t('accountsAddLabelPlaceholder'),
              disabled: !writable || settingsBusy === 'accounts' || busy,
              onChange: (event) => setNewAccountLabel(event.target.value),
            }),
            h('input', {
              className: 'mcloud-input',
              type: 'password',
              value: newAccountToken,
              placeholder: t('accountsAddTokenPlaceholder'),
              spellCheck: false,
              autoComplete: 'new-password',
              disabled: !writable || settingsBusy === 'accounts' || busy,
              onChange: (event) => setNewAccountToken(event.target.value),
            })),
          h('div', { className: 'mcloud-actions mcloud-actions-end' },
            h('button', {
              type: 'button',
              className: 'mcloud-button',
              disabled: busy || settingsBusy === 'accounts',
              onClick: () => void signInWithBrowser({ mode: 'add', label: newAccountLabel.trim() }),
            }, t('accountsAddBrowser')),
            h('button', {
              type: 'button',
              className: 'mcloud-button mcloud-button-primary',
              disabled: !writable || settingsBusy === 'accounts' || !newAccountToken.trim(),
              onClick: () => void addBackupAccount(),
            }, t('accountsAddBtn')))))

      const accountPanel = h(React.Fragment, null,
        h('div', { className: 'mcloud-panel mcloud-panel-stack' },
          h('div', { className: 'mcloud-actions' }, browserButton),
          feedback,
          divider,
          h('label', { className: 'mcloud-label', htmlFor: 'mcloud-token' }, t('tokenLabel')),
          input,
          help,
          h('div', { className: 'mcloud-actions mcloud-actions-end' }, saveButton, clearButton),
          h('p', { className: 'mcloud-hint' }, t('browserNote'))),
        accountPoolPanel)

      return h('div', { className: 'mcloud-section' },
        heading,
        intro,
        statusLine,
        expiryBanner,
        tabBar,
        activeTab === 'account' ? accountPanel : null,
        activeTab === 'models' ? h(React.Fragment, null, modelSettings, chatOptionsPanel) : null,
        activeTab === 'drive' ? driveSettings : null,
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
    function formatDriveSize(bytes) {
      const n = Number(bytes)
      if (!Number.isFinite(n) || n <= 0) return '—'
      const units = ['B', 'KB', 'MB', 'GB', 'TB']
      let v = n
      let i = 0
      while (v >= 1024 && i < units.length - 1) {
        v /= 1024
        i += 1
      }
      return i === 0 ? `${Math.trunc(v)} B` : `${v.toFixed(v >= 100 ? 0 : v >= 10 ? 1 : 2)} ${units[i]}`
    }

    function formatShortTime(raw) {
      const text = String(raw || '').trim()
      if (!text) return '—'
      const date = new Date(text)
      if (Number.isNaN(date.getTime())) return text.slice(0, 16)
      const pad = (x) => String(x).padStart(2, '0')
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
    }

    async function copyPlainText(text) {
      const value = String(text || '')
      if (!value) return false
      try {
        if (navigator?.clipboard?.writeText) {
          await navigator.clipboard.writeText(value)
          return true
        }
      } catch { /* fallback below */ }
      let area
      try {
        area = document.createElement('textarea')
        area.value = value
        area.style.position = 'fixed'
        area.style.opacity = '0'
        document.body.appendChild(area)
        area.select()
        return document.execCommand('copy')
      } catch {
        return false
      } finally {
        area?.remove?.()
      }
    }

    async function fetchDriveJson(url, options) {
      const res = await fetch(url, { credentials: 'include', ...(options || {}) })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        const err = new Error(body?.error || body?.message || `HTTP ${res.status}`)
        err.status = res.status
        err.code = body?.code || ''
        throw err
      }
      return body
    }

    const DRIVE_PANEL_STYLES = `
.mcloud-drive-page{box-sizing:border-box;display:flex;flex-direction:column;height:100%;min-height:0;padding:18px 22px;gap:14px;background:var(--dsw-alias-bg-layer-0,transparent);color:var(--dsw-alias-label-primary);font:inherit;overflow:hidden}
.mcloud-drive-header{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;flex-wrap:wrap}
.mcloud-drive-title-row{display:flex;align-items:center;gap:10px}
.mcloud-drive-title{margin:0;font-size:18px;font-weight:600;line-height:24px;color:var(--dsw-alias-label-primary)}
.mcloud-drive-subtitle{margin:3px 0 0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.mcloud-drive-badge{display:inline-flex;align-items:center;padding:2px 8px;border-radius:999px;font-size:11px;line-height:16px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary)}
.mcloud-drive-badge-warn{border-color:var(--dsw-alias-state-warning-primary,#d97706);color:var(--dsw-alias-state-warning-primary,#d97706)}
.mcloud-drive-badge-ok{border-color:var(--dsw-alias-state-success-primary);color:var(--dsw-alias-state-success-primary)}
.mcloud-drive-badge-err{border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary)}
.mcloud-drive-quota{display:flex;flex-direction:column;gap:5px;min-width:240px;max-width:340px;padding:8px 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-1)}
.mcloud-drive-quota-bar{height:6px;border-radius:999px;background:var(--dsw-alias-bg-layer-2);overflow:hidden}
.mcloud-drive-quota-fill{height:100%;border-radius:999px;background:var(--dsw-alias-brand-primary);transition:width .2s ease}
.mcloud-drive-quota-label{font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.mcloud-drive-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.mcloud-drive-subtabs{display:inline-flex;gap:2px;padding:3px;border-radius:10px;background:var(--dsw-alias-bg-layer-2)}
.mcloud-drive-subtab{box-sizing:border-box;height:28px;padding:0 14px;border:1px solid transparent;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;cursor:pointer;white-space:nowrap}
.mcloud-drive-subtab:hover{color:var(--dsw-alias-label-primary)}
.mcloud-drive-subtab-active{background:var(--dsw-alias-bg-layer-1);border-color:var(--dsw-alias-border-l2);color:var(--dsw-alias-label-primary);font-weight:600}
.mcloud-drive-toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.mcloud-drive-crumbs{display:flex;align-items:center;gap:4px;flex-wrap:wrap;min-width:0;flex:1;padding:6px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:9px;background:var(--dsw-alias-bg-layer-1);font-size:12px}
.mcloud-drive-crumb{padding:2px 6px;border:none;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;cursor:pointer}
.mcloud-drive-crumb:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.mcloud-drive-crumb-current{color:var(--dsw-alias-label-primary);font-weight:500}
.mcloud-drive-crumb-sep{color:var(--dsw-alias-label-dimmed);user-select:none}
.mcloud-drive-search{display:flex;align-items:center;gap:6px;min-width:220px}
.mcloud-drive-input{box-sizing:border-box;height:30px;padding:0 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;outline:none;min-width:0;flex:1}
.mcloud-drive-input:focus{border-color:var(--dsw-alias-brand-primary)}
.mcloud-drive-select{box-sizing:border-box;height:30px;padding:0 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;cursor:pointer}
.mcloud-drive-btn{box-sizing:border-box;height:30px;padding:0 11px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;cursor:pointer;white-space:nowrap}
.mcloud-drive-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
.mcloud-drive-btn:disabled{opacity:.45;cursor:not-allowed}
.mcloud-drive-btn-primary{background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground);border-color:transparent}
.mcloud-drive-btn-primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover)}
.mcloud-drive-btn-sm{height:24px;padding:0 8px;border-radius:6px;font-size:11px}
.mcloud-drive-btn-danger{color:var(--dsw-alias-state-error-primary)}
.mcloud-drive-inline-card{display:flex;flex-direction:column;gap:10px;padding:12px 14px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-1)}
.mcloud-drive-inline-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.mcloud-drive-inline-title{margin:0;font-size:13px;font-weight:600;color:var(--dsw-alias-label-primary)}
.mcloud-drive-banner{margin:0;padding:8px 12px;border-radius:8px;font-size:12px;line-height:18px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary)}
.mcloud-drive-banner-ok{border-color:var(--dsw-alias-state-success-primary);color:var(--dsw-alias-state-success-primary)}
.mcloud-drive-banner-err{border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary)}
.mcloud-drive-table-wrap{flex:1;min-height:0;overflow:auto;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-alias-bg-layer-1);transition:border-color .15s,background .15s}
.mcloud-drive-table-wrap-drop{border-color:var(--dsw-alias-brand-primary);border-style:dashed;background:var(--dsw-alias-bg-layer-2)}
.mcloud-drive-drop-banner{padding:8px 12px;font-size:12px;color:var(--dsw-alias-brand-primary);text-align:center;border-bottom:1px dashed var(--dsw-alias-brand-primary)}
.mcloud-drive-batch-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:8px 12px;border:1px solid var(--dsw-alias-brand-primary);border-radius:10px;background:var(--dsw-alias-bg-layer-2);font-size:12px}
.mcloud-drive-preview-body{max-height:420px;overflow:auto;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-0,transparent);padding:10px}
.mcloud-drive-preview-img{display:block;max-width:100%;max-height:390px;margin:0 auto;border-radius:6px;object-fit:contain}
.mcloud-drive-preview-pre{margin:0;white-space:pre-wrap;word-break:break-word;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px;line-height:18px;color:var(--dsw-alias-label-primary)}
.mcloud-drive-check-col{width:28px;text-align:center}
.mcloud-drive-check-col input{margin:0;accent-color:var(--dsw-alias-brand-primary);cursor:pointer}
.mcloud-drive-progress-track{height:5px;border-radius:999px;background:var(--dsw-alias-bg-layer-2);overflow:hidden;min-width:140px;flex:1}
.mcloud-drive-progress-fill{height:100%;border-radius:999px;background:var(--dsw-alias-brand-primary);transition:width .15s ease}
.mcloud-drive-table{width:100%;border-collapse:collapse;font-size:12px}
.mcloud-drive-table th{position:sticky;top:0;z-index:1;padding:9px 12px;text-align:left;font-weight:500;color:var(--dsw-alias-label-tertiary);background:var(--dsw-alias-bg-layer-2);border-bottom:1px solid var(--dsw-alias-border-l2);white-space:nowrap}
.mcloud-drive-table td{padding:9px 12px;border-bottom:1px solid var(--dsw-alias-border-l2);vertical-align:middle}
.mcloud-drive-table tr:last-child td{border-bottom:none}
.mcloud-drive-table tbody tr:hover{background:var(--dsw-alias-interactive-bg-hover)}
.mcloud-drive-name-cell{display:flex;align-items:center;gap:8px;min-width:0;max-width:460px}
.mcloud-drive-name-btn{border:none;padding:0;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-weight:500;text-align:left;cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mcloud-drive-name-btn:hover{text-decoration:underline;color:var(--dsw-alias-brand-primary)}
.mcloud-drive-name-text{color:var(--dsw-alias-label-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mcloud-drive-path-sub{display:block;font-size:11px;color:var(--dsw-alias-label-tertiary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mcloud-drive-row-actions{display:flex;align-items:center;gap:5px;flex-wrap:wrap}
.mcloud-drive-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:48px 20px;color:var(--dsw-alias-label-tertiary);font-size:13px;text-align:center}
.mcloud-drive-footer{display:flex;justify-content:center;padding:10px}
.mcloud-drive-share-link{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11px;color:var(--dsw-alias-brand-primary);word-break:break-all}
`

    function DrivePanelStyles() {
      return h('style', { 'data-mcloud-drive-panel': '' }, DRIVE_PANEL_STYLES)
    }

    function DriveBrowserPanel({ t }) {
      const [subTab, setSubTab] = React.useState('files')
      const [quota, setQuota] = React.useState(null)
      const [readOnly, setReadOnly] = React.useState(false)
      const [signedOut, setSignedOut] = React.useState(false)
      const [banner, setBanner] = React.useState(null)
      const [viewBusy, setViewBusy] = React.useState(false)
      const [actionBusy, setActionBusy] = React.useState(false)
      const viewRequest = React.useRef(null)
      const quotaRequest = React.useRef(null)
      const uploadRequest = React.useRef(null)

      // 多账号云盘切换状态
      const [driveAccounts, setDriveAccounts] = React.useState([])
      const [activeAccountId, setActiveAccountId] = React.useState('')

      // 文件浏览状态
      const [crumbs, setCrumbs] = React.useState([{ fileId: '/', name: '', path: '/' }])
      const [items, setItems] = React.useState([])
      const [nextCursor, setNextCursor] = React.useState('')
      const [orderBy, setOrderBy] = React.useState('updated_at')
      const [searchInput, setSearchInput] = React.useState('')
      const [searchState, setSearchState] = React.useState(null)
      const [uploadProgress, setUploadProgress] = React.useState(null)
      const [uploadFailures, setUploadFailures] = React.useState([])
      const [trashTarget, setTrashTarget] = React.useState(null)
      const [selectedIds, setSelectedIds] = React.useState([])
      const [moveCopyState, setMoveCopyState] = React.useState(null)
      const [previewState, setPreviewState] = React.useState(null)
      const [dragOver, setDragOver] = React.useState(false)
      const operationBusy = actionBusy || !!uploadProgress
      const busy = viewBusy || operationBusy
      const fileInputRef = React.useRef(null)

      // 行内新建文件夹 / 重命名 / 创建分享状态
      const [mkdirOpen, setMkdirOpen] = React.useState(false)
      const [mkdirName, setMkdirName] = React.useState('')
      const [renameTarget, setRenameTarget] = React.useState(null)
      const [renameDraft, setRenameDraft] = React.useState('')
      const [shareTarget, setShareTarget] = React.useState(null)
      const [shareName, setShareName] = React.useState('')
      const [shareExpiry, setShareExpiry] = React.useState(7)
      const [shareEncrypt, setShareEncrypt] = React.useState(true)
      const [shareResult, setShareResult] = React.useState(null)

      // 我的分享状态
      const [shareKind, setShareKind] = React.useState('sent')
      const [shares, setShares] = React.useState([])
      const [shareNext, setShareNext] = React.useState(0)

      // 回收站状态
      const [trashItems, setTrashItems] = React.useState([])
      const [trashCursor, setTrashCursor] = React.useState('')

      const mountedRef = React.useRef(true)
      React.useEffect(() => {
        mountedRef.current = true
        return () => {
          mountedRef.current = false
          viewRequest.current?.abort()
          quotaRequest.current?.abort()
          uploadRequest.current?.abort()
        }
      }, [])

      const currentFolder = crumbs[crumbs.length - 1] || { fileId: '/', name: '', path: '/' }

      const handleApiError = React.useCallback((error) => {
        if (!mountedRef.current) return
        if (error?.status === 401 || error?.code === 'MISSING_CREDENTIAL' || error?.code === 'INVALID_CREDENTIAL') {
          setSignedOut(true)
        }
        setBanner({ kind: 'error', text: String(error?.message ?? error) })
      }, [])

      const loadQuota = React.useCallback(async (acctId = activeAccountId) => {
        quotaRequest.current?.abort()
        const req = new AbortController()
        quotaRequest.current = req
        try {
          const url = acctId ? `${DRIVE_QUOTA_ROUTE}?accountId=${encodeURIComponent(acctId)}` : DRIVE_QUOTA_ROUTE
          const res = await fetchDriveJson(url, { signal: req.signal })
          if (req.signal.aborted || !mountedRef.current) return
          setSignedOut(false)
          setQuota(res.quota || null)
          setReadOnly(res.drive?.readOnly === true)
          if (Array.isArray(res.accounts)) setDriveAccounts(res.accounts)
          if (res.accountId && !acctId) setActiveAccountId(res.accountId)
        } catch (error) {
          if (!req.signal.aborted && error?.status === 401) {
            if (mountedRef.current) setSignedOut(true)
          }
        }
      }, [activeAccountId])

      // All visible lists share a single request owner. Even a response that
      // has already reached response.json() must not overwrite a newer view.
      const loadView = React.useCallback(async (url, commit, append = false) => {
        viewRequest.current?.abort()
        const req = new AbortController()
        viewRequest.current = req
        setViewBusy(true)
        if (!append) setBanner(null)
        try {
          const res = await fetchDriveJson(url, { signal: req.signal })
          if (req.signal.aborted || !mountedRef.current) return false
          setSignedOut(false)
          commit(res)
          return true
        } catch (error) {
          if (!req.signal.aborted) handleApiError(error)
          return false
        } finally {
          if (mountedRef.current && viewRequest.current === req) setViewBusy(false)
        }
      }, [handleApiError])

      const loadFolder = React.useCallback((folder, { cursor = '', append = false, sort = orderBy, trail, accountId = activeAccountId } = {}) => {
        const params = new URLSearchParams()
        if (folder?.fileId) params.set('fileId', folder.fileId)
        else params.set('path', folder?.path || '/')
        if (cursor) params.set('cursor', cursor)
        if (accountId) params.set('accountId', accountId)
        params.set('orderBy', sort)
        params.set('orderDirection', sort === 'name' ? 'ASC' : 'DESC')
        return loadView(`${DRIVE_LIST_ROUTE}?${params}`, (res) => {
          const nextItems = Array.isArray(res.items) ? res.items : []
          setItems((prev) => (append ? [...prev, ...nextItems] : nextItems))
          setNextCursor(res.nextPageCursor || '')
          setSearchState(null)
          setOrderBy(sort)
          if (trail) {
            const fileId = res.folder?.fileId || folder.fileId
            setCrumbs([...trail.slice(0, -1), { ...folder, fileId }])
            setSearchInput('')
            setMkdirOpen(false)
            setRenameTarget(null)
            setShareTarget(null)
            setShareResult(null)
            setMoveCopyState(null)
            setPreviewState(null)
            setUploadFailures([])
          }
          if (!append) {
            setTrashTarget(null)
            setSelectedIds([])
          }
        }, append)
      }, [orderBy, activeAccountId, loadView])

      const loadShares = React.useCallback((kind, start = 1, accountId = activeAccountId) => {
        const params = new URLSearchParams({ kind, start, end: start + SHARE_PAGE_SIZE - 1 })
        if (accountId) params.set('accountId', accountId)
        const append = start > 1
        return loadView(`${DRIVE_SHARES_ROUTE}?${params}`, (res) => {
          const batch = Array.isArray(res.items) ? res.items : []
          setShareKind(kind)
          setShares((prev) => append ? [...prev, ...batch] : batch)
          const next = start + batch.length
          const more = res.count > 0 ? next <= res.count : batch.length === SHARE_PAGE_SIZE
          setShareNext(batch.length && more ? next : 0)
        }, append)
      }, [activeAccountId, loadView])

      const loadTrash = React.useCallback(({ cursor = '', append = false, accountId = activeAccountId } = {}) => {
        const params = new URLSearchParams()
        if (cursor) params.set('cursor', cursor)
        if (accountId) params.set('accountId', accountId)
        const query = params.toString()
        const url = query ? `${DRIVE_TRASH_ROUTE}?${query}` : DRIVE_TRASH_ROUTE
        return loadView(url, (res) => {
          const nextItems = Array.isArray(res.items) ? res.items : []
          setTrashItems((prev) => (append ? [...prev, ...nextItems] : nextItems))
          setTrashCursor(res.nextPageCursor || '')
        }, append)
      }, [activeAccountId, loadView])

      // Snapshot the initial loader: changing sort or activeAccountId must not re-fire initial mount.
      const initialFolderLoad = React.useRef(loadFolder)
      const initialQuotaLoad = React.useRef(loadQuota)
      React.useEffect(() => {
        void initialQuotaLoad.current('')
        void initialFolderLoad.current({ fileId: '/', name: '', path: '/' })
      }, [])

      const switchAccount = React.useCallback((nextId) => {
        if (operationBusy || nextId === activeAccountId) return
        setActiveAccountId(nextId)
        setPreviewState(null)
        setMoveCopyState(null)
        setSelectedIds([])
        setTrashTarget(null)
        const root = { fileId: '/', name: '', path: '/' }
        setCrumbs([root])
        void loadQuota(nextId)
        if (subTab === 'files') void loadFolder(root, { trail: [root], accountId: nextId })
        else if (subTab === 'shares') void loadShares(shareKind, 1, nextId)
        else void loadTrash({ accountId: nextId })
      }, [operationBusy, activeAccountId, subTab, shareKind, loadQuota, loadFolder, loadShares, loadTrash])

      const switchTab = React.useCallback((next) => {
        if (operationBusy) return
        setSubTab(next)
        setBanner(null)
        setTrashTarget(null)
        if (next === 'files') void loadFolder(currentFolder)
        if (next === 'shares') void loadShares(shareKind)
        if (next === 'trash') void loadTrash()
      }, [operationBusy, currentFolder, loadFolder, loadShares, loadTrash, shareKind])

      const refreshCurrent = React.useCallback(() => {
        void loadQuota()
        if (subTab === 'files') void loadFolder(currentFolder)
        else if (subTab === 'shares') void loadShares(shareKind)
        else void loadTrash()
      }, [subTab, currentFolder, shareKind, loadQuota, loadFolder, loadShares, loadTrash])

      const openFolder = React.useCallback((item) => {
        if (operationBusy) return
        const nextPath = item.path || (currentFolder.path === '/' ? `/${item.name}` : `${currentFolder.path}/${item.name}`)
        const nextCrumb = { fileId: item.fileId, name: item.name, path: nextPath }
        // Search can jump across multiple levels. Intermediate crumbs resolve
        // by absolute path if their fileId hasn't been loaded yet.
        const trail = [...crumbs]
        const prefix = currentFolder.path === '/' ? '/' : `${currentFolder.path}/`
        if (nextPath.startsWith(prefix)) {
          let path = prefix
          for (const name of nextPath.slice(prefix.length).split('/').slice(0, -1)) {
            path += name
            trail.push({ name, path })
            path += '/'
          }
        }
        void loadFolder(nextCrumb, { trail: [...trail, nextCrumb] })
      }, [operationBusy, currentFolder, crumbs, loadFolder])

      const jumpToCrumb = React.useCallback((index) => {
        if (operationBusy) return
        const next = crumbs.slice(0, index + 1)
        const target = next[next.length - 1] || { fileId: '/', name: '', path: '/' }
        void loadFolder(target, { trail: next })
      }, [operationBusy, crumbs, loadFolder])

      const runSearch = React.useCallback(async () => {
        if (operationBusy) return
        const q = searchInput.trim()
        if (!q) {
          void loadFolder(currentFolder)
          return
        }
        const params = new URLSearchParams({ q, path: currentFolder.path || '/' })
        if (currentFolder.fileId) params.set('fileId', currentFolder.fileId)
        if (activeAccountId) params.set('accountId', activeAccountId)
        return loadView(`${DRIVE_SEARCH_ROUTE}?${params}`, (res) => {
          setItems(Array.isArray(res.matches) ? res.matches : [])
          setNextCursor('')
          setTrashTarget(null)
          setSelectedIds([])
          setSearchState({ query: res.query || q, scannedDirs: res.scannedDirs || 0, partial: res.truncated === true })
        })
      }, [operationBusy, searchInput, currentFolder, activeAccountId, loadFolder, loadView])

      const runAction = React.useCallback(async (payload, onDone) => {
        if (busy || readOnly) return
        setActionBusy(true)
        setBanner(null)
        try {
          const body = activeAccountId ? { ...payload, accountId: activeAccountId } : payload
          const res = await fetchDriveJson(DRIVE_ACTION_ROUTE, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
          })
          if (!mountedRef.current) return
          if (typeof onDone === 'function' && await onDone(res) === false) return
          if (mountedRef.current) setBanner({ kind: 'ok', text: t('driveActionDone') })
        } catch (error) {
          handleApiError(error)
        } finally {
          if (mountedRef.current) setActionBusy(false)
        }
      }, [busy, readOnly, activeAccountId, handleApiError, t])

      const copyWithFeedback = React.useCallback(async (text) => {
        const copied = await copyPlainText(text)
        if (!mountedRef.current) return
        setBanner(copied ? { kind: 'ok', text: t('driveCopied') } : { kind: 'error', text: t('driveCopyFailed') })
      }, [t])

      const copyShare = (share) => {
        const url = share.url || share.linkId || ''
        return copyWithFeedback(share.passwd ? `${url} ${fill(t('driveShareCodeLabel'), { code: share.passwd })}` : url)
      }

      const handleDownload = React.useCallback(async (item, copyOnly = false) => {
        setActionBusy(true)
        setBanner(null)
        try {
          const params = new URLSearchParams({ fileId: item.fileId })
          if (activeAccountId) params.set('accountId', activeAccountId)
          const res = await fetchDriveJson(`${DRIVE_LINK_ROUTE}?${params}`)
          if (!mountedRef.current) return
          if (copyOnly) {
            await copyWithFeedback(res.url)
          } else {
            let safeHref = ''
            try {
              const parsed = new URL(String(res.url || ''), window.location.href)
              if (parsed.protocol === 'https:' || parsed.protocol === 'http:') safeHref = parsed.href
            } catch { /* invalid url */ }
            if (!safeHref) throw new Error('不安全的下载链接协议')
            const anchor = document.createElement('a')
            anchor.href = safeHref
            anchor.target = '_blank'
            anchor.rel = 'noopener noreferrer'
            anchor.download = item.name || ''
            document.body.appendChild(anchor)
            anchor.click()
            document.body.removeChild(anchor)
          }
        } catch (error) {
          handleApiError(error)
        } finally {
          if (mountedRef.current) setActionBusy(false)
        }
      }, [activeAccountId, handleApiError, copyWithFeedback])

      const handlePreview = React.useCallback(async (item) => {
        if (operationBusy || item.type === 'folder') return
        setActionBusy(true)
        setBanner(null)
        setPreviewState({ loading: true, name: item.name, fileId: item.fileId, size: item.size })
        try {
          const params = new URLSearchParams({ fileId: item.fileId, name: item.name || '' })
          if (activeAccountId) params.set('accountId', activeAccountId)
          const res = await fetchDriveJson(`${DRIVE_PREVIEW_ROUTE}?${params}`)
          if (!mountedRef.current) return
          setPreviewState({ ...res, loading: false, item })
        } catch (error) {
          if (mountedRef.current) setPreviewState(null)
          handleApiError(error)
        } finally {
          if (mountedRef.current) setActionBusy(false)
        }
      }, [operationBusy, activeAccountId, handleApiError])

      const handleRefInChat = React.useCallback(async (item) => {
        const parts = [`fileId=${item.fileId}`]
        if (item.name) parts.push(`name=${String(item.name).replace(/[\r\n\]]+/g, '')}`)
        const itemPath = item.path || (currentFolder.path === '/' ? `/${item.name}` : `${currentFolder.path}/${item.name}`)
        if (itemPath) parts.push(`path=${String(itemPath).replace(/[\r\n\]]+/g, '')}`)
        if (activeAccountId && activeAccountId !== 'primary') parts.push(`account=${activeAccountId}`)
        const copied = await copyPlainText(`[mcloud-file:${parts.join(',')}]`)
        if (!mountedRef.current) return
        setBanner(copied ? { kind: 'ok', text: t('driveRefCopied') } : { kind: 'error', text: t('driveCopyFailed') })
      }, [currentFolder.path, activeAccountId, t])

      const handleUploadFiles = React.useCallback(async (fileList) => {
        const list = Array.from(fileList || [])
        if (!list.length || busy || readOnly || uploadRequest.current) return
        const req = new AbortController()
        uploadRequest.current = req
        const failures = []
        let uploaded = 0
        let rapidCount = 0
        setBanner(null)
        setUploadFailures([])
        try {
          for (let i = 0; i < list.length; i += 1) {
            if (req.signal.aborted || !mountedRef.current) break
            const file = list[i]
            setUploadProgress({ current: i + 1, total: list.length, name: file.name, percent: 0, chunked: false })
            if (!file.size) {
              failures.push({ name: file.name, reason: t('driveUploadEmpty') })
              continue
            }
            if (file.size > MAX_CHUNKED_UPLOAD_BYTES) {
              failures.push({ name: file.name, reason: t('driveUploadTooBigChunked') })
              continue
            }
            const needsChunked = file.size > MAX_BROWSER_UPLOAD_BYTES
            if (needsChunked && typeof file.slice !== 'function') {
              failures.push({ name: file.name, reason: t('driveUploadLarge') })
              continue
            }
            try {
              let res
              if (needsChunked) {
                let uploadId = ''
                try {
                  const init = await fetchDriveJson(DRIVE_UPLOAD_INIT_ROUTE, {
                    method: 'POST',
                    signal: req.signal,
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({
                      fileName: file.name,
                      size: file.size,
                      parentFileId: currentFolder.fileId || '/',
                      remoteDir: currentFolder.path || '/',
                      ...(activeAccountId ? { accountId: activeAccountId } : {}),
                    }),
                  })
                  uploadId = init.uploadId
                  const chunkSize = Math.min(PANEL_UPLOAD_CHUNK_BYTES, Number(init.chunkSize) || PANEL_UPLOAD_CHUNK_BYTES)
                  let offset = 0
                  let chunkIndex = 0
                  while (offset < file.size) {
                    if (req.signal.aborted) break
                    const nextEnd = Math.min(file.size, offset + chunkSize)
                    const piece = file.slice(offset, nextEnd)
                    await fetchDriveJson(DRIVE_UPLOAD_CHUNK_ROUTE, {
                      method: 'POST',
                      signal: req.signal,
                      headers: {
                        'content-type': 'application/octet-stream',
                        'x-mcloud-upload-id': uploadId,
                        'x-mcloud-chunk-index': String(chunkIndex),
                      },
                      body: piece,
                    })
                    offset = nextEnd
                    chunkIndex += 1
                    if (mountedRef.current) {
                      setUploadProgress({
                        current: i + 1,
                        total: list.length,
                        name: file.name,
                        percent: Math.min(99, Math.round((offset / file.size) * 100)),
                        chunked: true,
                      })
                    }
                  }
                  if (req.signal.aborted) {
                    if (uploadId) {
                      void fetch(DRIVE_UPLOAD_ABORT_ROUTE, {
                        method: 'POST',
                        credentials: 'include',
                        headers: { 'content-type': 'application/json' },
                        body: JSON.stringify({ uploadId }),
                      }).catch(() => {})
                    }
                    break
                  }
                  res = await fetchDriveJson(DRIVE_UPLOAD_FINISH_ROUTE, {
                    method: 'POST',
                    signal: req.signal,
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ uploadId }),
                  })
                } catch (chunkErr) {
                  if (uploadId) {
                    void fetch(DRIVE_UPLOAD_ABORT_ROUTE, {
                      method: 'POST',
                      credentials: 'include',
                      headers: { 'content-type': 'application/json' },
                      body: JSON.stringify({ uploadId }),
                    }).catch(() => {})
                  }
                  throw chunkErr
                }
              } else {
                const headers = {
                  'content-type': 'application/octet-stream',
                  'x-mcloud-filename': encodeURIComponent(file.name),
                  'x-mcloud-parent-id': encodeURIComponent(currentFolder.fileId || '/'),
                  'x-mcloud-remote-dir': encodeURIComponent(currentFolder.path || '/'),
                }
                if (activeAccountId) headers['x-mcloud-account-id'] = encodeURIComponent(activeAccountId)
                res = await fetchDriveJson(DRIVE_UPLOAD_ROUTE, {
                  method: 'POST',
                  signal: req.signal,
                  headers,
                  body: file,
                })
              }
              uploaded += 1
              if (res?.rapid) rapidCount += 1
            } catch (error) {
              if (req.signal.aborted) break
              if (error.status === 401 || error.code === 'DRIVE_READ_ONLY') throw error
              failures.push({ file, name: file.name, reason: String(error.message || error) })
            }
          }
          if (!mountedRef.current) return
          if (uploaded || req.signal.aborted) {
            void loadQuota()
            await loadFolder(currentFolder)
          }
          if (!mountedRef.current) return
          setUploadFailures(failures)
          const summary = fill(t('driveUploadSummary'), { ok: uploaded, failed: failures.length })
          const rapidNote = rapidCount > 0 ? fill(t('driveUploadRapid'), { count: rapidCount }) : ''
          setBanner((prev) => ({
            kind: failures.length || req.signal.aborted || prev?.kind === 'error' ? 'error' : 'ok',
            text: [summary, rapidNote, req.signal.aborted && t('driveUploadStopped'), prev?.text].filter(Boolean).join(' '),
          }))
        } catch (error) {
          handleApiError(error)
        } finally {
          uploadRequest.current = null
          if (mountedRef.current) setUploadProgress(null)
          if (fileInputRef.current) fileInputRef.current.value = ''
        }
      }, [busy, readOnly, currentFolder, activeAccountId, loadFolder, loadQuota, handleApiError, t])

      const handleCreateFolder = React.useCallback(async () => {
        const name = mkdirName.trim()
        if (!name) return
        await runAction({ op: 'mkdir', name, parentFileId: currentFolder.fileId || '/' }, () => {
          setMkdirOpen(false)
          setMkdirName('')
          return loadFolder(currentFolder)
        })
      }, [mkdirName, currentFolder, runAction, loadFolder])

      const handleRenameSubmit = React.useCallback(async () => {
        const name = renameDraft.trim()
        if (!renameTarget || !name) return
        await runAction({ op: 'rename', fileId: renameTarget.fileId, name }, () => {
          setRenameTarget(null)
          setRenameDraft('')
          return loadFolder(currentFolder)
        })
      }, [renameTarget, renameDraft, currentFolder, runAction, loadFolder])

      const handleShareSubmit = React.useCallback(async () => {
        if (!shareTarget) return
        const targets = Array.isArray(shareTarget.items) ? shareTarget.items : [shareTarget]
        const fileIds = targets.filter((entry) => entry.type !== 'folder').map((entry) => entry.fileId)
        const folderIds = targets.filter((entry) => entry.type === 'folder').map((entry) => entry.fileId)
        const payload = {
          op: 'share_create',
          name: shareName.trim() || shareTarget.name,
          encrypted: shareEncrypt,
          expiresDays: Number(shareExpiry) || 0,
          ...(fileIds.length ? { fileIds } : {}),
          ...(folderIds.length ? { folderIds } : {}),
        }
        await runAction(payload, (res) => {
          setShareResult(res)
          setShareTarget(null)
          setSelectedIds([])
        })
      }, [shareTarget, shareName, shareEncrypt, shareExpiry, runAction])

      const handleMoveCopySubmit = React.useCallback(async () => {
        if (!moveCopyState) return
        const destPath = String(moveCopyState.destPath || '').trim() || '/'
        await runAction({
          op: moveCopyState.op,
          fileIds: moveCopyState.fileIds,
          toParentPath: destPath,
        }, () => {
          setMoveCopyState(null)
          setSelectedIds([])
          void loadQuota()
          return loadFolder(currentFolder)
        })
      }, [moveCopyState, runAction, loadQuota, loadFolder, currentFolder])

      const toggleSelectItem = (fileId) => {
        setSelectedIds((prev) => (prev.includes(fileId) ? prev.filter((id) => id !== fileId) : [...prev, fileId]))
      }
      const toggleSelectAll = () => {
        if (!items.length) return
        setSelectedIds((prev) => (prev.length === items.length ? [] : items.map((item) => item.fileId)))
      }
      const openMoveCopy = (op, targetItems) => {
        const ids = targetItems.map((entry) => entry.fileId).filter(Boolean)
        if (!ids.length) return
        setMoveCopyState({ op, fileIds: ids, destPath: currentFolder.path || '/' })
      }

      const accountSwitcher = driveAccounts.length > 1
        ? h('select', {
          className: 'mcloud-drive-select',
          'aria-label': t('driveAccountSwitch'),
          value: activeAccountId || driveAccounts[0]?.id || '',
          disabled: operationBusy,
          onChange: (event) => switchAccount(event.target.value),
        }, driveAccounts.map((acc) => h('option', { key: acc.id, value: acc.id }, acc.label || acc.masked || acc.id)))
        : null

      const quotaCard = quota
        ? h('div', { className: 'mcloud-drive-quota' },
          h('div', { className: 'mcloud-drive-quota-bar' },
            h('div', { className: 'mcloud-drive-quota-fill', style: { width: `${Math.min(100, Math.max(0, Number(quota.usedPercent) || 0))}%` } })),
          h('div', { className: 'mcloud-drive-quota-label' },
            fill(t('driveQuotaText'), { used: quota.usedText, total: quota.totalText, free: quota.freeText })))
        : null

      const header = h('div', { className: 'mcloud-drive-header' },
        h('div', null,
          h('div', { className: 'mcloud-drive-title-row' },
            h(NavIcon, { size: 20, active: true }),
            h('h1', { className: 'mcloud-drive-title' }, t('drivePanelTitle')),
            readOnly ? h('span', { className: 'mcloud-drive-badge mcloud-drive-badge-warn' }, t('driveReadOnlyBadge')) : null,
            accountSwitcher),
          h('p', { className: 'mcloud-drive-subtitle' }, t('drivePanelSubtitle'))),
        quotaCard)

      if (signedOut) {
        return h('div', { className: 'mcloud-drive-page' },
          header,
          h('div', { className: 'mcloud-drive-table-wrap' },
            h('div', { className: 'mcloud-drive-empty' },
              h('p', null, t('driveNeedSignIn')),
              h('button', { type: 'button', className: 'mcloud-drive-btn', onClick: refreshCurrent }, t('driveRefresh')))))
      }

      const navBar = h('div', { className: 'mcloud-drive-bar' },
        h('div', { className: 'mcloud-drive-subtabs', role: 'tablist' },
          h('button', { type: 'button', role: 'tab', 'aria-selected': subTab === 'files', className: `mcloud-drive-subtab${subTab === 'files' ? ' mcloud-drive-subtab-active' : ''}`, onClick: () => switchTab('files') }, t('driveTabFiles')),
          h('button', { type: 'button', role: 'tab', 'aria-selected': subTab === 'shares', className: `mcloud-drive-subtab${subTab === 'shares' ? ' mcloud-drive-subtab-active' : ''}`, onClick: () => switchTab('shares') }, t('driveTabShares')),
          h('button', { type: 'button', role: 'tab', 'aria-selected': subTab === 'trash', className: `mcloud-drive-subtab${subTab === 'trash' ? ' mcloud-drive-subtab-active' : ''}`, onClick: () => switchTab('trash') }, t('driveTabTrash'))),
        h('div', { className: 'mcloud-drive-toolbar' },
          subTab === 'files'
            ? h(React.Fragment, null,
              h('input', {
                ref: fileInputRef,
                type: 'file',
                multiple: true,
                style: { display: 'none' },
                onChange: (event) => void handleUploadFiles(event.target.files),
              }),
              h('button', {
                type: 'button',
                className: 'mcloud-drive-btn mcloud-drive-btn-primary',
                disabled: busy || readOnly,
                onClick: () => fileInputRef.current?.click(),
              }, uploadProgress
                ? (uploadProgress.chunked
                  ? fill(t('driveUploadChunking'), { name: uploadProgress.name, percent: uploadProgress.percent })
                  : fill(t('driveUploading'), uploadProgress))
                : t('driveUpload')),
              uploadProgress ? h('button', {
                type: 'button', className: 'mcloud-drive-btn', disabled: viewBusy,
                onClick: () => uploadRequest.current?.abort(),
              }, t('driveCancel')) : null,
              h('button', {
                type: 'button',
                className: 'mcloud-drive-btn',
                disabled: busy || readOnly,
                onClick: () => { setMkdirOpen((v) => !v); setMkdirName('') },
              }, t('driveNewFolder')),
              h('select', {
                className: 'mcloud-drive-select',
                value: orderBy,
                disabled: busy,
                onChange: (event) => {
                  const nextSort = event.target.value
                  void loadFolder(currentFolder, { sort: nextSort })
                },
              },
              h('option', { value: 'updated_at' }, t('driveSortUpdated')),
              h('option', { value: 'name' }, t('driveSortName')),
              h('option', { value: 'size' }, t('driveSortSize'))))
            : null,
          subTab === 'shares'
            ? h('div', { className: 'mcloud-drive-subtabs' },
              h('button', { type: 'button', disabled: operationBusy, className: `mcloud-drive-subtab${shareKind === 'sent' ? ' mcloud-drive-subtab-active' : ''}`, onClick: () => void loadShares('sent') }, t('driveShareSent')),
              h('button', { type: 'button', disabled: operationBusy, className: `mcloud-drive-subtab${shareKind === 'received' ? ' mcloud-drive-subtab-active' : ''}`, onClick: () => void loadShares('received') }, t('driveShareReceived')))
            : null,
          h('button', { type: 'button', className: 'mcloud-drive-btn', disabled: busy, onClick: refreshCurrent }, t('driveRefresh'))))

      const bannerNode = banner
        ? h('p', { className: `mcloud-drive-banner${banner.kind === 'ok' ? ' mcloud-drive-banner-ok' : banner.kind === 'error' ? ' mcloud-drive-banner-err' : ''}`, role: 'status' }, banner.text)
        : null

      const uploadErrors = subTab === 'files' && uploadFailures.length
        ? h('div', { className: 'mcloud-drive-inline-card', style: { maxHeight: '130px', overflowY: 'auto' } },
          uploadFailures.some((item) => item.file) ? h('button', {
            type: 'button', className: 'mcloud-drive-btn', disabled: busy || readOnly,
            onClick: () => void handleUploadFiles(uploadFailures.map((item) => item.file).filter(Boolean)),
          }, t('driveRetryFailed')) : null,
          uploadFailures.map((item, index) => h('div', { key: index }, `${item.name} — ${item.reason}`)))
        : null

      const trashConfirm = subTab === 'files' && trashTarget
        ? h('div', { className: 'mcloud-drive-inline-card', role: 'alert' },
          h('div', { className: 'mcloud-drive-inline-row' },
            h('span', { className: 'mcloud-drive-inline-title' },
              Array.isArray(trashTarget.fileIds)
                ? fill(t('driveTrashBatchQuestion'), { count: trashTarget.fileIds.length })
                : fill(t('driveTrashQuestion'), { name: trashTarget.name })),
            h('button', { type: 'button', className: 'mcloud-drive-btn', disabled: busy, onClick: () => setTrashTarget(null) }, t('driveCancel')),
            h('button', {
              type: 'button', className: 'mcloud-drive-btn mcloud-drive-btn-danger', disabled: busy || readOnly,
              onClick: () => void runAction({
                op: 'trash',
                fileIds: Array.isArray(trashTarget.fileIds) ? trashTarget.fileIds : [trashTarget.fileId],
              }, () => {
                setTrashTarget(null)
                setSelectedIds([])
                void loadQuota()
                return loadFolder(currentFolder)
              }),
            }, t('driveTrashConfirm'))))
        : null

      const selectedItems = items.filter((entry) => selectedIds.includes(entry.fileId))
      const batchBar = subTab === 'files' && selectedItems.length > 0
        ? h('div', { className: 'mcloud-drive-batch-bar' },
          h('span', { className: 'mcloud-drive-inline-title' }, fill(t('driveBatchSelected'), { count: selectedItems.length })),
          h('div', { className: 'mcloud-drive-row-actions' },
            h('button', { type: 'button', className: 'mcloud-drive-btn mcloud-drive-btn-sm', disabled: busy || readOnly, onClick: () => openMoveCopy('move', selectedItems) }, t('driveActMove')),
            h('button', { type: 'button', className: 'mcloud-drive-btn mcloud-drive-btn-sm', disabled: busy || readOnly, onClick: () => openMoveCopy('copy', selectedItems) }, t('driveActCopyTo')),
            h('button', {
              type: 'button', className: 'mcloud-drive-btn mcloud-drive-btn-sm', disabled: busy || readOnly,
              onClick: () => {
                setShareTarget({ name: selectedItems[0].name, items: selectedItems })
                setShareName(selectedItems.length === 1 ? selectedItems[0].name : `${selectedItems[0].name} 等 ${selectedItems.length} 项`)
                setShareExpiry(7)
                setShareEncrypt(true)
                setShareResult(null)
              },
            }, t('driveBatchShare')),
            h('button', {
              type: 'button', className: 'mcloud-drive-btn mcloud-drive-btn-sm mcloud-drive-btn-danger', disabled: busy || readOnly,
              onClick: () => setTrashTarget({ fileIds: selectedItems.map((entry) => entry.fileId) }),
            }, t('driveBatchTrash')),
            h('button', { type: 'button', className: 'mcloud-drive-btn mcloud-drive-btn-sm', onClick: () => setSelectedIds([]) }, t('driveBatchClear'))))
        : null

      const quickFolders = items.filter((entry) => entry.type === 'folder').slice(0, 6)
      const parentFolderPath = crumbs.length > 1 ? (crumbs[crumbs.length - 2]?.path || '/') : ''
      const moveCopyCard = subTab === 'files' && moveCopyState
        ? h('div', { className: 'mcloud-drive-inline-card' },
          h('p', { className: 'mcloud-drive-inline-title' },
            fill(moveCopyState.op === 'copy' ? t('driveCopyTitle') : t('driveMoveTitle'), { count: moveCopyState.fileIds.length })),
          h('div', { className: 'mcloud-drive-inline-row' },
            h('input', {
              className: 'mcloud-drive-input',
              type: 'text',
              value: moveCopyState.destPath,
              placeholder: t('driveDestPlaceholder'),
              onChange: (event) => setMoveCopyState((prev) => ({ ...prev, destPath: event.target.value })),
              onKeyDown: (event) => { if (event.key === 'Enter') void handleMoveCopySubmit() },
            }),
            h('button', {
              type: 'button', className: 'mcloud-drive-btn mcloud-drive-btn-primary', disabled: busy || readOnly,
              onClick: () => void handleMoveCopySubmit(),
            }, moveCopyState.op === 'copy' ? t('driveCopyConfirm') : t('driveMoveConfirm')),
            h('button', { type: 'button', className: 'mcloud-drive-btn', onClick: () => setMoveCopyState(null) }, t('driveCancel'))),
          h('div', { className: 'mcloud-drive-row-actions' },
            h('button', { type: 'button', className: 'mcloud-drive-btn mcloud-drive-btn-sm', onClick: () => setMoveCopyState((prev) => ({ ...prev, destPath: '/' })) }, t('driveDestRoot')),
            parentFolderPath ? h('button', { type: 'button', className: 'mcloud-drive-btn mcloud-drive-btn-sm', onClick: () => setMoveCopyState((prev) => ({ ...prev, destPath: parentFolderPath })) }, t('driveDestParent')) : null,
            quickFolders.map((folderItem) => {
              const fp = folderItem.path || (currentFolder.path === '/' ? `/${folderItem.name}` : `${currentFolder.path}/${folderItem.name}`)
              return h('button', { key: folderItem.fileId, type: 'button', className: 'mcloud-drive-btn mcloud-drive-btn-sm', onClick: () => setMoveCopyState((prev) => ({ ...prev, destPath: fp })) }, `📁 ${folderItem.name}`)
            })))
        : null

      const previewCard = subTab === 'files' && previewState
        ? h('div', { className: 'mcloud-drive-inline-card' },
          h('div', { className: 'mcloud-drive-bar' },
            h('span', { className: 'mcloud-drive-inline-title' }, fill(t('drivePreviewTitle'), { name: previewState.name || '' })),
            h('div', { className: 'mcloud-drive-row-actions' },
              previewState.kind === 'text' && previewState.text
                ? h('button', { type: 'button', className: 'mcloud-drive-btn mcloud-drive-btn-sm', onClick: () => void copyWithFeedback(previewState.text) }, t('driveActCopy'))
                : null,
              previewState.item
                ? h('button', { type: 'button', className: 'mcloud-drive-btn mcloud-drive-btn-sm', disabled: busy, onClick: () => void handleDownload(previewState.item, false) }, t('driveActDownload'))
                : null,
              h('button', { type: 'button', className: 'mcloud-drive-btn mcloud-drive-btn-sm', onClick: () => setPreviewState(null) }, t('drivePreviewClose')))),
          previewState.loading
            ? h('p', { className: 'mcloud-drive-banner' }, t('drivePreviewLoading'))
            : previewState.kind === 'image' && previewState.rawUrl
              ? h('div', { className: 'mcloud-drive-preview-body' },
                h('img', { className: 'mcloud-drive-preview-img', src: previewState.rawUrl, alt: previewState.name || '' }))
              : previewState.kind === 'text'
                ? h(React.Fragment, null,
                  previewState.truncated ? h('p', { className: 'mcloud-drive-banner' }, t('drivePreviewTruncated')) : null,
                  h('div', { className: 'mcloud-drive-preview-body' },
                    h('pre', { className: 'mcloud-drive-preview-pre' }, previewState.text || '')))
                : h('p', { className: 'mcloud-drive-banner' }, previewState.message || ''))
        : null

      const filesToolbar = subTab === 'files'
        ? h('div', { className: 'mcloud-drive-bar' },
          h('div', { className: 'mcloud-drive-crumbs' },
            crumbs.length > 1
              ? h('button', { type: 'button', className: 'mcloud-drive-btn mcloud-drive-btn-sm', disabled: busy, onClick: () => jumpToCrumb(crumbs.length - 2) }, t('driveBack'))
              : null,
            crumbs.map((crumb, idx) => h(React.Fragment, { key: `${crumb.fileId}:${idx}` },
              idx > 0 ? h('span', { className: 'mcloud-drive-crumb-sep' }, '/') : null,
              h('button', {
                type: 'button',
                className: `mcloud-drive-crumb${idx === crumbs.length - 1 ? ' mcloud-drive-crumb-current' : ''}`,
                onClick: () => jumpToCrumb(idx),
              }, idx === 0 ? t('driveRootName') : crumb.name)))),
          h('div', { className: 'mcloud-drive-search' },
            h('input', {
              className: 'mcloud-drive-input',
              type: 'text',
              value: searchInput,
              placeholder: t('driveSearchPlaceholder'),
              onChange: (event) => setSearchInput(event.target.value),
              onKeyDown: (event) => { if (event.key === 'Enter') void runSearch() },
            }),
            h('button', { type: 'button', className: 'mcloud-drive-btn', disabled: busy, onClick: () => void runSearch() }, t('driveSearchBtn')),
            searchState
              ? h('button', { type: 'button', className: 'mcloud-drive-btn', disabled: busy, onClick: () => { setSearchInput(''); void loadFolder(currentFolder) } }, t('driveSearchClear'))
              : null))
        : null

      const mkdirCard = subTab === 'files' && mkdirOpen
        ? h('div', { className: 'mcloud-drive-inline-card' },
          h('div', { className: 'mcloud-drive-inline-row' },
            h('input', {
              className: 'mcloud-drive-input',
              type: 'text',
              value: mkdirName,
              placeholder: t('driveNewFolderPlaceholder'),
              onChange: (event) => setMkdirName(event.target.value),
              onKeyDown: (event) => { if (event.key === 'Enter') void handleCreateFolder() },
            }),
            h('button', { type: 'button', className: 'mcloud-drive-btn mcloud-drive-btn-primary', disabled: busy || !mkdirName.trim(), onClick: () => void handleCreateFolder() }, t('driveCreateConfirm')),
            h('button', { type: 'button', className: 'mcloud-drive-btn', onClick: () => setMkdirOpen(false) }, t('driveCancel'))))
        : null

      const renameCard = subTab === 'files' && renameTarget
        ? h('div', { className: 'mcloud-drive-inline-card' },
          h('div', { className: 'mcloud-drive-inline-row' },
            h('span', { className: 'mcloud-drive-inline-title' }, fill(t('driveRenamePrompt'), { name: renameTarget.name })),
            h('input', {
              className: 'mcloud-drive-input',
              type: 'text',
              value: renameDraft,
              onChange: (event) => setRenameDraft(event.target.value),
              onKeyDown: (event) => { if (event.key === 'Enter') void handleRenameSubmit() },
            }),
            h('button', { type: 'button', className: 'mcloud-drive-btn mcloud-drive-btn-primary', disabled: busy || !renameDraft.trim(), onClick: () => void handleRenameSubmit() }, t('driveRenameConfirm')),
            h('button', { type: 'button', className: 'mcloud-drive-btn', onClick: () => setRenameTarget(null) }, t('driveCancel'))))
        : null

      const shareFormCard = subTab === 'files' && shareTarget
        ? h('div', { className: 'mcloud-drive-inline-card' },
          h('p', { className: 'mcloud-drive-inline-title' }, fill(t('driveShareTitle'), { name: shareTarget.name })),
          h('div', { className: 'mcloud-drive-inline-row' },
            h('input', {
              className: 'mcloud-drive-input',
              type: 'text',
              value: shareName,
              placeholder: t('driveShareNamePlaceholder'),
              onChange: (event) => setShareName(event.target.value),
            }),
            h('select', {
              className: 'mcloud-drive-select',
              value: String(shareExpiry),
              onChange: (event) => setShareExpiry(Number(event.target.value)),
            },
            h('option', { value: '0' }, t('driveSharePerm')),
            h('option', { value: '7' }, t('driveShareSeven')),
            h('option', { value: '1' }, t('driveShareOne'))),
            h('label', { className: 'mcloud-credits-check' },
              h('input', { type: 'checkbox', checked: shareEncrypt, onChange: (event) => setShareEncrypt(event.target.checked) }),
              h('span', null, t('driveShareEncrypt'))),
            h('button', { type: 'button', className: 'mcloud-drive-btn mcloud-drive-btn-primary', disabled: busy, onClick: () => void handleShareSubmit() }, t('driveShareCreateBtn')),
            h('button', { type: 'button', className: 'mcloud-drive-btn', onClick: () => setShareTarget(null) }, t('driveCancel'))))
        : null

      const shareResultCard = subTab === 'files' && shareResult
        ? h('div', { className: 'mcloud-drive-inline-card' },
          h('div', { className: 'mcloud-drive-inline-row' },
            h('span', { className: 'mcloud-drive-inline-title' }, t('driveShareResultTitle')),
            shareResult.passwd ? h('span', { className: 'mcloud-drive-badge mcloud-drive-badge-ok' }, fill(t('driveShareCodeLabel'), { code: shareResult.passwd })) : null),
          h('div', { className: 'mcloud-drive-inline-row' },
            h('span', { className: 'mcloud-drive-share-link' }, shareResult.url || shareResult.linkId),
            h('button', {
              type: 'button',
              className: 'mcloud-drive-btn mcloud-drive-btn-sm mcloud-drive-btn-primary',
              onClick: () => void copyShare(shareResult),
            }, t('driveActCopy')),
            h('button', { type: 'button', className: 'mcloud-drive-btn mcloud-drive-btn-sm', onClick: () => setShareResult(null) }, t('driveCancel'))))
        : null

      let tableBody = null
      if (subTab === 'files') {
        const onDragOver = (event) => {
          event.preventDefault?.()
          if (!readOnly && !busy) setDragOver(true)
        }
        const onDragLeave = () => setDragOver(false)
        const onDrop = (event) => {
          event.preventDefault?.()
          setDragOver(false)
          if (readOnly || busy) return
          const dropped = event.dataTransfer?.files
          if (dropped && dropped.length) void handleUploadFiles(dropped)
        }
        tableBody = h('div', {
          className: `mcloud-drive-table-wrap${dragOver ? ' mcloud-drive-table-wrap-drop' : ''}`,
          onDragOver,
          onDragLeave,
          onDrop,
        },
        dragOver ? h('div', { className: 'mcloud-drive-drop-banner' }, t('driveDropHint')) : null,
        uploadProgress && uploadProgress.chunked
          ? h('div', { className: 'mcloud-drive-inline-row', style: { padding: '8px 12px', borderBottom: '1px solid var(--dsw-alias-border-l2)' } },
            h('span', { className: 'mcloud-hint' }, fill(t('driveUploadChunking'), { name: uploadProgress.name, percent: uploadProgress.percent })),
            h('div', { className: 'mcloud-drive-progress-track' },
              h('div', { className: 'mcloud-drive-progress-fill', style: { width: `${uploadProgress.percent}%` } })))
          : null,
        searchState
          ? h('p', { className: 'mcloud-drive-banner', style: { border: 'none', borderBottom: '1px solid var(--dsw-alias-border-l2)', borderRadius: 0 } },
            fill(t('driveSearchSummary'), { query: searchState.query, count: items.length, dirs: searchState.scannedDirs }),
            searchState.partial ? ` · ${t('driveSearchPartial')}` : null)
          : null,
        busy && items.length === 0
          ? h('div', { className: 'mcloud-drive-empty' }, t('driveLoadingList'))
          : items.length === 0
            ? h('div', { className: 'mcloud-drive-empty' }, searchState?.partial ? t('driveSearchPartial') : searchState ? t('driveEmptySearch') : t('driveEmptyFolder'))
            : h('table', { className: 'mcloud-drive-table' },
              h('thead', null,
                h('tr', null,
                  h('th', { className: 'mcloud-drive-check-col' },
                    h('input', {
                      type: 'checkbox',
                      checked: items.length > 0 && selectedIds.length === items.length,
                      onChange: toggleSelectAll,
                    })),
                  h('th', null, t('driveColName')),
                  h('th', null, t('driveColSize')),
                  h('th', null, t('driveColUpdated')),
                  h('th', null, t('driveColActions')))),
              h('tbody', null, items.map((item) => {
                const canPreview = item.type !== 'folder' && PREVIEW_EXT_RE.test(item.name || '')
                return h('tr', { key: item.fileId },
                  h('td', { className: 'mcloud-drive-check-col' },
                    h('input', {
                      type: 'checkbox',
                      checked: selectedIds.includes(item.fileId),
                      onChange: () => toggleSelectItem(item.fileId),
                    })),
                  h('td', null,
                    h('div', { className: 'mcloud-drive-name-cell' },
                      h('span', { 'aria-hidden': true }, item.type === 'folder' ? '📁' : '📄'),
                      h('div', { style: { minWidth: 0, flex: 1 } },
                        item.type === 'folder'
                          ? h('button', { type: 'button', className: 'mcloud-drive-name-btn', onClick: () => openFolder(item) }, item.name)
                          : canPreview
                            ? h('button', { type: 'button', className: 'mcloud-drive-name-btn', title: item.name, onClick: () => void handlePreview(item) }, item.name)
                            : h('span', { className: 'mcloud-drive-name-text', title: item.name }, item.name),
                        searchState && item.path ? h('span', { className: 'mcloud-drive-path-sub' }, item.path) : null))),
                  h('td', null, item.type === 'folder' ? '—' : formatDriveSize(item.size)),
                  h('td', null, formatShortTime(item.updatedAt || item.createdAt)),
                  h('td', null,
                    h('div', { className: 'mcloud-drive-row-actions' },
                      item.type === 'folder'
                        ? h('button', { type: 'button', className: 'mcloud-drive-btn mcloud-drive-btn-sm', onClick: () => openFolder(item) }, t('driveActOpen'))
                        : h(React.Fragment, null,
                          canPreview ? h('button', { type: 'button', className: 'mcloud-drive-btn mcloud-drive-btn-sm', disabled: busy, onClick: () => void handlePreview(item) }, t('driveActPreview')) : null,
                          h('button', { type: 'button', className: 'mcloud-drive-btn mcloud-drive-btn-sm', disabled: busy, onClick: () => void handleRefInChat(item) }, t('driveActRefChat')),
                          h('button', { type: 'button', className: 'mcloud-drive-btn mcloud-drive-btn-sm', disabled: busy, onClick: () => void handleDownload(item, false) }, t('driveActDownload')),
                          h('button', { type: 'button', className: 'mcloud-drive-btn mcloud-drive-btn-sm', disabled: busy, onClick: () => void handleDownload(item, true) }, t('driveActCopyLink'))),
                      h('button', {
                        type: 'button',
                        className: 'mcloud-drive-btn mcloud-drive-btn-sm',
                        disabled: busy || readOnly,
                        onClick: () => openMoveCopy('move', [item]),
                      }, t('driveActMove')),
                      h('button', {
                        type: 'button',
                        className: 'mcloud-drive-btn mcloud-drive-btn-sm',
                        disabled: busy || readOnly,
                        onClick: () => { setShareTarget(item); setShareName(item.name); setShareExpiry(7); setShareEncrypt(true); setShareResult(null) },
                      }, t('driveActShare')),
                      h('button', {
                        type: 'button',
                        className: 'mcloud-drive-btn mcloud-drive-btn-sm',
                        disabled: busy || readOnly,
                        onClick: () => { setRenameTarget(item); setRenameDraft(item.name) },
                      }, t('driveActRename')),
                      h('button', {
                        type: 'button',
                        className: 'mcloud-drive-btn mcloud-drive-btn-sm mcloud-drive-btn-danger',
                        disabled: busy || readOnly,
                        onClick: () => setTrashTarget(item),
                      }, t('driveActTrash')))))
              }))),
        nextCursor
          ? h('div', { className: 'mcloud-drive-footer' },
            h('button', { type: 'button', className: 'mcloud-drive-btn', disabled: busy, onClick: () => void loadFolder(currentFolder, { cursor: nextCursor, append: true }) }, t('driveLoadMore')))
          : null)
      } else if (subTab === 'shares') {
        tableBody = h('div', { className: 'mcloud-drive-table-wrap' },
          busy && shares.length === 0
            ? h('div', { className: 'mcloud-drive-empty' }, t('driveLoadingList'))
            : shares.length === 0
              ? h('div', { className: 'mcloud-drive-empty' }, t('driveShareEmpty'))
              : h('table', { className: 'mcloud-drive-table' },
                h('thead', null,
                  h('tr', null,
                    h('th', null, t('driveColName')),
                    h('th', null, t('driveShareExpiry')),
                    h('th', null, t('driveColActions')))),
                h('tbody', null, shares.map((share) => h('tr', { key: share.linkId },
                  h('td', null,
                    h('div', { style: { display: 'flex', flexDirection: 'column', gap: '4px' } },
                      h('div', { className: 'mcloud-drive-inline-row' },
                        h('span', { className: 'mcloud-drive-name-text' }, share.name || share.linkId),
                        h('span', { className: `mcloud-drive-badge ${share.invalid ? 'mcloud-drive-badge-err' : 'mcloud-drive-badge-ok'}` }, share.invalid ? t('driveShareInvalid') : t('driveShareValid')),
                        share.passwd ? h('span', { className: 'mcloud-drive-badge' }, fill(t('driveShareCodeLabel'), { code: share.passwd })) : null),
                      h('span', { className: 'mcloud-drive-share-link' }, share.url),
                      h('span', { className: 'mcloud-drive-path-sub' }, fill(t('driveShareStats'), { views: share.browsing, downloads: share.downloads, saves: share.saves })))),
                  h('td', null, formatShortTime(share.expiresAt || share.createdAt)),
                  h('td', null,
                    h('div', { className: 'mcloud-drive-row-actions' },
                      h('button', {
                        type: 'button',
                        className: 'mcloud-drive-btn mcloud-drive-btn-sm',
                        onClick: () => void copyShare(share),
                      }, t('driveActCopy')),
                      shareKind === 'sent'
                        ? h('button', {
                          type: 'button',
                          className: 'mcloud-drive-btn mcloud-drive-btn-sm mcloud-drive-btn-danger',
                          disabled: busy || readOnly,
                          onClick: () => void runAction({ op: 'share_cancel', linkIds: [share.linkId] }, () => loadShares(shareKind)),
                        }, t('driveActCancelShare'))
                        : null)))))),
          shareNext
            ? h('div', { className: 'mcloud-drive-footer' },
              h('button', { type: 'button', className: 'mcloud-drive-btn', disabled: busy, onClick: () => void loadShares(shareKind, shareNext) }, t('driveLoadMore')))
            : null)
      } else {
        tableBody = h('div', { className: 'mcloud-drive-table-wrap' },
          h('p', { className: 'mcloud-drive-banner', style: { border: 'none', borderBottom: '1px solid var(--dsw-alias-border-l2)', borderRadius: 0 } }, t('driveTrashNote')),
          busy && trashItems.length === 0
            ? h('div', { className: 'mcloud-drive-empty' }, t('driveLoadingList'))
            : trashItems.length === 0
              ? h('div', { className: 'mcloud-drive-empty' }, t('driveTrashEmpty'))
              : h('table', { className: 'mcloud-drive-table' },
                h('thead', null,
                  h('tr', null,
                    h('th', null, t('driveColName')),
                    h('th', null, t('driveColSize')),
                    h('th', null, t('driveColUpdated')),
                    h('th', null, t('driveColActions')))),
                h('tbody', null, trashItems.map((item) => h('tr', { key: item.fileId },
                  h('td', null,
                    h('div', { className: 'mcloud-drive-name-cell' },
                      h('span', { 'aria-hidden': true }, item.type === 'folder' ? '📁' : '📄'),
                      h('span', { className: 'mcloud-drive-name-text' }, item.name),
                      item.remainingDays !== null ? h('span', { className: 'mcloud-drive-badge' }, fill(t('driveTrashRemain'), { days: item.remainingDays })) : null)),
                  h('td', null, item.type === 'folder' ? '—' : formatDriveSize(item.size)),
                  h('td', null, formatShortTime(item.trashedAt)),
                  h('td', null,
                    h('button', {
                      type: 'button',
                      className: 'mcloud-drive-btn mcloud-drive-btn-sm mcloud-drive-btn-primary',
                      disabled: busy || readOnly,
                      onClick: () => void runAction({ op: 'restore', fileIds: [item.fileId] }, () => { void loadQuota(); return loadTrash() }),
                    }, t('driveActRestore'))))))),
          trashCursor
            ? h('div', { className: 'mcloud-drive-footer' },
              h('button', { type: 'button', className: 'mcloud-drive-btn', disabled: busy, onClick: () => void loadTrash({ cursor: trashCursor, append: true }) }, t('driveLoadMore')))
            : null)
      }

      return h('div', { className: 'mcloud-drive-page' },
        header,
        navBar,
        filesToolbar,
        batchBar,
        moveCopyCard,
        previewCard,
        mkdirCard,
        renameCard,
        shareFormCard,
        shareResultCard,
        trashConfirm,
        bannerNode,
        uploadErrors,
        tableBody)
    }

    function createInjector(ctx, t) {
      return () => ({
        t,
        get remote() {
          return ctx.remote
        },
        openDrivePanel: () => ctx.get?.('layout')?.selectPanel?.(DRIVE_PANEL_ID),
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
.mcloud-warn-banner{margin:4px 0 0;padding:8px 10px;border-radius:8px;border:1px solid var(--dsw-alias-state-warning-primary,#d97706);background:var(--dsw-alias-bg-layer-1);font-size:12px;line-height:18px;color:var(--dsw-alias-state-warning-primary,#d97706)}
.mcloud-field-stack{display:flex;flex-direction:column;gap:6px}
.mcloud-textarea{box-sizing:border-box;width:100%;padding:8px 10px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;line-height:18px;resize:vertical;outline:none}
.mcloud-textarea:focus{border-color:var(--dsw-alias-brand-primary)}
.mcloud-select{box-sizing:border-box;height:32px;padding:0 10px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px}
.mcloud-button-sm{height:24px;padding:0 9px;border-radius:12px;font-size:11px}
.mcloud-button-danger{color:var(--dsw-alias-state-error-primary)}
.mcloud-confirm-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:8px 10px;border:1px solid var(--dsw-alias-state-error-primary);border-radius:8px}
.mcloud-pool-list{display:flex;flex-direction:column;gap:8px}
.mcloud-pool-row{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:10px 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-1)}
.mcloud-pool-info{display:flex;flex-direction:column;gap:4px;min-width:0;flex:1}
.mcloud-pool-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.mcloud-pool-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.mcloud-pool-add{display:flex;flex-direction:column;gap:8px;padding-top:10px;border-top:1px solid var(--dsw-alias-border-l2)}
.mcloud-pool-add-row{display:grid;grid-template-columns:minmax(140px,1fr) minmax(220px,2fr);gap:8px}
.mcloud-tag-ok{border-color:var(--dsw-alias-state-success-primary);color:var(--dsw-alias-state-success-primary)}
.mcloud-tag-warn{border-color:var(--dsw-alias-state-warning-primary,#d97706);color:var(--dsw-alias-state-warning-primary,#d97706)}
.mcloud-tag-err{border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary)}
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

        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: DRIVE_PANEL_ID,
          order: 35,
          label: () => boundT('drivePanelNav'),
        }, NavIcon))

        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: DRIVE_PANEL_ID,
          locale: LOCALE_NAMESPACE,
          inject: () => ({ t }),
        }, (props) => h(React.Fragment, null, h(DrivePanelStyles), h(DriveBrowserPanel, props))))
      },
    }
  },
})
