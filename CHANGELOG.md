# Changelog

## 0.3.1

### 兼容（DSH 0.4.0）
- **Cordis 关联服务键名**：`client.js` 将废弃的 `remote.credentials` 注入键迁至 DSH `0.4.0` 规范的 `remote:credentials`，并在 `tests/client.test.mjs` 增加回归断言。
- **额度条弹层 Portal**：`CreditDock` 优先通过宿主标准 hook `useDocumentPortal()` 将弹层渲染至 `document.body`，避免受 composer 容器裁切；旧宿主无该 hook 时自动回退原内联定位。
- **预发布 peerDependencies 兼容**：扩展 `@deepseek-ai/dsh-credentials` 与 `@deepseek-ai/dsh-llm` 的 `peerDependencies` 范围以覆盖 `0.3.x` / `0.4.x` 预发布与正式版本。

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
