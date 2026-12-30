# Changelog

## 0.4.0

### 新增
- **多账号池与自动故障转移（`src/pool.js`）**：支持添加多个移动云盘账号（独立备注、启停、优先级排序与默认云盘账号指定），所有令牌均通过 DSH 凭据服务分别存储，偏好文件不保存明文；当主账号限流、额度耗尽、令牌失效或模型切换排队时，回复输出前自动切换至下一个健康账号，并按账号隔离上游 `sessionId`。
- **令牌有效期预警（`src/credential.js`）**：在 `/mcloud`、设置页与底部额度条弹层展示各账号令牌剩余天数，并在临近过期（3 天内）或已过期时给出明确预警标识。
- **灵犀 AI × 个人云盘打通**：
  - **云盘文件直引提问**：支持在对话中粘贴 `[mcloud-file:fileId=...,name=...]` 或 `[mcloud-file:path=...]` 直接引用个人云盘已有文件，无需下载再重复上传；侧栏面板每行文件新增「引用」按钮一键复制。
  - **对话临时附件清理**：设置页「云盘」新增 `/AI空间/AI助手/对话文件` 扫描预览与按时间（全部 / 7 天前 / 30 天前）批量移入回收站功能，受只读保护约束且绝不永久删除。
  - **联网搜索开关**：设置页「模型」新增「默认开启联网搜索」开关（`webSearchEnabled`），纯写代码或本地分析时可随时关闭。
- **Agent 云盘目录白名单（`driveAllowedPaths`）**：设置页可配置允许 5 个 `mcloud_drive_*` 工具访问的云盘绝对路径列表；启用后自动校验所有路径参数与已验证的 `fileId` 归属，并拒绝跨目录访问与全盘回收站还原。
- **可视化云盘面板升级**：
  - 支持多账号切换、图片与文本/Markdown/代码在线预览（安全代理输出 `nosniff` + `CSP: default-src 'none'`，拒绝直接渲染 SVG）。
  - 新增多选复选框、批量操作条（移动 / 复制 / 批量分享 / 批量移入回收站）与目标目录快捷选择卡片。
  - 新增拖拽上传与后端分片流式上传（单分片 8 MB、单文件上限升至 512 MB），展示实时百分比进度与 SHA-256 秒传命中提示。
- **图标与界面截图**：补齐 `assets/icon-180.png` 市场图标与 `docs/images/` 三张功能截图。

## 0.3.2

### 修复
- **覆盖下载**：先写同目录独占临时文件，完整写入、核对已知长度并关闭后才替换目标；下载中断、取消、超限或短写失败保留原件。未指定覆盖时继续拒绝覆盖同名文件。
- **目录与搜索**：切换排序不再请求根目录，过期结果不再覆盖当前视图；导航成功后更新面包屑，搜索跳转保留中间层级。修复零深度、ID 搜索路径及分页漏报；遇到搜索预算或重复游标时明确标识结果不完整。
- **面板操作**：批量上传先检查大小，支持停止后续上传、失败汇总与重试；分享列表支持分页，复制失败不再误报成功，移入回收站前需要确认。
- **模型**：禁止空选保存为全选；同账号切换模型至对话响应头返回前串行化，防止旧流完成时覆盖新模型缓存。

### 行为变更
- **分享默认值**：面板、工具和底层分享接口默认有效期为 7 天、请求生成提取码。需要永久或无码链接时仍可显式指定；工具保留 `withExtractCode` 参数名。
- 明确网络传输和云盘附件说明，补齐开发环境依赖及离线回归测试。

## 0.3.1

### 兼容（DSH 0.4.0）
- **Cordis 关联服务键名**：`client.js` 将废弃的 `remote.credentials` 注入键迁至 DSH `0.4.0` 规范的 `remote:credentials`，并在 `tests/client.test.mjs` 增加回归断言。
- **额度条弹层 Portal**：`CreditDock` 优先通过宿主标准 hook `useDocumentPortal()` 将弹层渲染至 `document.body`，避免受 composer 容器裁切；旧宿主无该 hook 时自动回退原内联定位。
- **预发布 peerDependencies 兼容**：扩展 `@deepseek-ai/dsh-credentials` 与 `@deepseek-ai/dsh-llm` 的 `peerDependencies` 范围以覆盖 `0.3.x` / `0.4.x` 预发布与正式版本。

### 安全与健壮性修复
- **Agent 本地路径边界与防覆盖**：`mcloud_drive_upload` 与 `mcloud_drive_read(action="download")` 严格限制在当前工作区目录内（含符号链接逃逸检测）；下载默认使用 `wx` 原子创建，拒绝静默覆盖已有本地文件（需显式 `overwrite: true`）。
- **流式传输与 OOM 防护**：`downloadDriveFile` 改为流式落盘并强制 200 MB 上限；`uploadDriveFile` 改为流式计算 SHA-256 与按分片读取并设 1 GB 上限；`readDriveTextFile` 的 Range 兜底改用有界流读取；超限响应主动 `cancel()` 释放连接；面板上传路由前置 `content-length` 拦截。
- **链接与端点协议校验**：`getDownloadUrl` 与前端下载点击均强制校验 `https:`/`http:` 协议，拦截 `javascript:` 等危险协议；`MCLOUD_*_BASE` 环境变量强制 `https://`（仅本地回环放行 `http://`）。
- **CDP 登录与本地缓存收口**：`src/login.js` 严格按 `139.com` 主机名后缀过滤页面与 Cookie，修复 Windows 退出时 `taskkill` 与临时配置目录删除的竞态；`src/prefs.js` 使用随机临时文件名与 `0o600` 权限避免并发写冲突；`src/account.js` 与 `src/credits.js` 改用 SHA-256 哈希键缓存，切换凭据时同时作废旧凭据缓存。

## 0.3.0

### 新增
- **移动云盘个人云客户端（`src/drive.js`）**：复用现有 Basic 令牌与 `Mcloud-Sign` 签名，支持空间配额查询、目录列表与路径解析、有界递归搜索、临时下载直链、文本直读、下载到本地、本地文件/缓冲区上传（SHA-256 秒传与 100 MB 分片）、新建文件夹、重命名、移动、复制、移入回收站、回收站列表与还原（不提供永久删除），以及分享外链创建、列表查询（发出/收到）与取消分享。
- **5 个 Agent 工具（`src/drive-tools.js`）**：注册 `mcloud_drive_browse`（含 `trash_list`）、`mcloud_drive_read`、`mcloud_drive_upload`、`mcloud_drive_manage`（含 `restore`）与 `mcloud_drive_share` 到 `ctx.tools`，所有模型均可直接调用移动云盘。
- **可视化云盘浏览面板（`client.js` + `index.js`）**：在 DSH 左侧栏注册「移动云盘」独立面板，支持容量进度条、文件浏览与面包屑导航、递归搜索、浏览器直传文件、获取直链下载、新建文件夹、重命名、移入回收站、回收站还原，以及创建/复制/取消分享链接；新增 `/api/mcloud-lingxi/drive/{quota,list,search,link,trash,shares,action,upload}` 认证接口。
- **`/mcloud-ls` 斜杠命令**：支持 `/mcloud-ls`（根目录 + 空间配额）、`/mcloud-ls /路径`、`/mcloud-ls quota`、`/mcloud-ls trash` 与 `/mcloud-ls shares`。
- **设置页「云盘」页签**：支持随时开关移动云盘 Agent 工具（动态挂载/卸载）、开启只读保护模式（`enableDriveTools` / `driveReadOnly` 持久化到偏好文件），并可一键跳转打开云盘浏览面板。

## 0.2.0

### 修复
- **兜底模型思考位**：`huoshan_deepseek_v4_1_flash`、`huoshan_glm_5_3`、`jiutian` 在兜底清单里改为 `thinking: false`（与上游实测 `enableSetThinking` 一致，避免离线时出现假思考开关）。
- **流式分割器误报**：文本里只是提到 `【工具调用`（或 `<invoke`）而后续没有 `{`/闭合标签时，判定为叙述并释放全文，不再永久吞掉正文。
- **可选模型全选/全不选**：`modelDraft` 不再用 `[]` 兼表两种状态；取消最后一个模型不会弹回全选。
- **工具调用被当正文输出**：历史里工具调用原先渲染成 `【工具调用 name=…】{…}`，模型会照抄该格式，而解析器只认 `<tool_call>`，导致整段调用泄漏成正文。现在历史改用规范 `<tool_call>` 渲染，解析器同时兼容 `【工具调用】` 旧格式（含多行/嵌套 JSON 配平），流式阶段 hold 半截标记，工具手册加硬约束。
- **保存可选模型后不立即生效**：保存 `enabledModels` 后补发 `llm/models-updated` 事件，模型选择器立即重查 `listModels()`，无需重启宿主。

### 新增
- **输入框工具行**：`conversation.input.left` 显示剩余额度，`conversation.composer.dock` 显示「剩余额度 · Provider · 模型 · 倍率」，点开为逐账号明细弹层（60s 轮询、可强制刷新）。
- **状态接口**：新增 `/api/mcloud-lingxi/status`、`/dock`、`/enabled-models`（走 `connection.fetch`，同源可访问）。
- **可选模型**：设置卡片新增「账号 / 模型 / 显示」三页签；「模型」勾选写入 `enabledModels` 白名单（空=全部），并过滤模型选择器。
- **模型信息**：模型行显示 能力标签（原生多模态 / 可思考 / 联网）、上下文、输出上限、倍率。
- **显示开关**：`showCreditDock` / `showModelDetail` 控制底部两段显隐。
- **余额缓存**：`src/credits.js` 60s TTL + 单飞，令牌变更时失效。
- **偏好持久化**：`src/prefs.js` 把开关/白名单/倍率存到 `$DSH_HOME/.mcloud-lingxi-prefs.json`（不依赖宿主 configEditor）。
- **模态判定**：`src/vision.js` 按上游 `ability` 文案 + 代号/名称特征判定；`inputModalities` 只对原生多模态模型声明 `['text','image']`（与账号元数据一致）。

### 说明
- 倍率上游未提供（`tokenRatio` 为 null），仅 `modelRatios` 配置时显示。
- 上下文窗口按路由固定为 256k；仅当上游当轮字符上限 >380k 时按字符换算（`maxInputLength` 只用于 `dialogue` 字符预算）。
