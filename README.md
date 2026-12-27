# dsh-mcloud-lingxi

把中国移动云盘「灵犀」AI 接进 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 的模型提供商插件。

装上之后，灵犀的模型会出现在 DSH 的模型选择器里，和别的提供商没有区别。

## 功能

- **手机号登录**：`/mcloud-login` 开一个受控浏览器窗口，输手机号、收短信、填验证码，插件自动读取登录态
- **流式对话**：逐字返回，不是等整段生成完才显示
- **思考开关**：模型支持深度思考时，编辑器里有思考档位控制
- **联网搜索**：每轮固定开，回答带引用编号
- **工具调用**：读写文件、执行命令、搜索网页都能用（提示词约定 + 标准 `tool_calls`）
- **图片与文档提问**：截图、PDF、Word 先传进云盘，再就着内容提问
- **模型跟随账号**：模型清单来自账号白名单，不是硬编码
- `/mcloud` 查看账号、可用模型数与本月剩余 Token
- **底部额度条**：输入框工具行显示剩余 Token 额度，点开看各账号明细（当前单账号一行）
- **模型与倍率**：底部条同排显示「Provider 移动云盘灵犀 · 模型 · x倍率」，倍率可在设置里按模型配置
- **可选模型**：设置卡片里勾选要出现在模型选择器里的模型（配置项 `enabledModels`，空=全部）
- **个人云盘工具**：复用当前登录态注册 `mcloud_drive_browse`、`mcloud_drive_read`、`mcloud_drive_upload`、`mcloud_drive_manage`、`mcloud_drive_share` 五个 Agent 工具（所有模型均可调用），支持查空间、列目录、搜索、取直链、读文本、下载、上传、建目录、改名、移动、复制、回收站列表与还原，以及创建/查询/取消分享外链
- **可视化云盘浏览面板**：侧栏新增「移动云盘」面板，可图形化浏览目录、搜索、上传下载、整理文件、管理我的分享与还原回收站
- **`/mcloud-ls` 命令与只读保护**：输入 `/mcloud-ls`（支持 `/路径`、`quota`、`trash`、`shares`）快速查看云盘；设置页「云盘」页签可随时启停云盘工具或开启只读保护

## 安装

在 DSH 的 **Plugins** 页面添加本地目录，或把整个目录放进 profile 后按包名安装。

命令行安装（注意装完还要注册 bundle）：

```bash
dsh plugin --profile desktop add github:fufu10103/dsh-mcloud-lingxi
```

`dsh plugin` 只装依赖，**不会**把包注册成 profile 的 bundle。装完要手动在 `~/.dsh/profiles/<name>/package.json` 的 `dsh.profile.bundles` 数组里加上 `dsh-mcloud-lingxi`。走 Plugins 页面则一步到位。

依赖这些由 DSH 自带的包（作为 peerDependencies 声明，不打包进来）：

- `@deepseek-ai/dsh-llm`
- `@deepseek-ai/dsh-credentials`
- `@deepseek-ai/schemastery`

## 安全

这个插件会启动浏览器、读环境变量、连本地调试端口——这些都是浏览器登录必需的，但静态扫描器会标记它们。

**逐条说明见 [SECURITY.md](SECURITY.md)**，包括为什么需要、边界在哪、怎么关掉。

一句话版本：不收集、不上传、不外发任何数据；唯一的出站流量是和你自己的云盘账号对话；不想用浏览器登录就设 `MCLOUD_DISABLE_CDP=1`，改用粘贴令牌。

## 登录

两种方式：

- **设置页粘贴令牌**：**Settings → 移动云盘**，把 Basic 令牌粘进输入框。保存后下一轮对话立刻生效，不用重启。
- **手机号验证码登录**：对话里运行 `/mcloud-login`，在弹出的窗口输手机号、收短信、填验证码。插件自动读取登录态，关窗并清理临时配置。

设置里能看到当前登录状态（已登录会显示掩码），也能一键退出登录。

## 用法

登录后在模型选择器里挑一个灵犀模型，然后照常对话。

## 限制

这些是上游本身的边界，不是插件没做完：

- **只接入灵犀通道**。云盘里还有 MClaw 智能体，走 WebSocket、要单独订购套餐、工具全在服务端，本插件不接入。
- **模型是账号级状态**。切模型改的是整个账号的配置，所以两个会话同时用不同模型时，切模型那一步会按账号排队。
- **思考是单个布尔值**。上游没有强度档位，所谓档位是客户端概念。插件把「关闭思考 / 思考」映射到这个布尔值。
- **上下文上限按字符算**。上游对当前轮有字符数上限，不是 token 数。插件把历史放进不受这个限制的槽位，所以长对话不会因为这个上限失败。
- **额度读不到时只显示登录态**。权益接口偶尔取不到数据，那时 `/mcloud` 只报账号和令牌有效期。
- **网页版没有 AI 入口**。灵犀只在云盘 App 里，插件依赖的是 App 内嵌前端用的同一套接口。

## 环境变量

| 变量 | 默认值 | 说明 |
|---|---|---|
| `MCLOUD_AI_BASE` | `https://ai.yun.139.com` | 对话网关 |
| `MCLOUD_USER_BASE` | `https://user-njs.yun.139.com` | 账号网关 |
| `MCLOUD_BENEFIT_BASE` | `https://ypqy.mcloud.139.com` | 额度接口 |
| `MCLOUD_PERSONAL_BASE` | `https://personal-kd-njs.yun.139.com` | 个人云盘文件与回收站接口 |
| `MCLOUD_ORCH_BASE` | `https://yun.139.com` | 个人云盘分享外链网关 |
| `MCLOUD_BROWSER_EXE` | 自动查找 | 浏览器可执行文件路径 |
| `MCLOUD_DISABLE_CDP` | 未设置 | 设置后禁用浏览器登录 |
| `MCLOUD_SOURCE_CHANNEL` | `101` | 渠道号 |
| `MCLOUD_H5_VERSION` | `2.4.2` | 请求里的前端版本 |

## 开发

```bash
node --test tests/
```

测试全部离线跑：假上游用本地 HTTP 服务器复现真实的帧格式，不需要账号，也不需要网络。

## 实现要点

几个不那么显然的地方，写在这里省得下次重新踩：

- **`dialogue` 和 `prompt` 是两个槽位**。上游只对 `dialogue`（当前轮）做字符数校验，而且耗时随字符数线性增长；`prompt`（系统提示 + 工具手册 + 历史）没有这个限制。所以历史放 `prompt`。
- **`outContent` 是增量，不是累计**。每帧只带新增的字。当累计值拼接会把词切断，工具标记也会被切碎——所以在流式过程中按增量拼，而不是每帧覆盖。
- **流可以在 HTTP 200 里失败**。失败帧长 `{success:false, code, message}`。只看状态码会把失败当成功。
- **登录态在浏览器里，不在磁盘上**。Chrome 运行期间 cookie 库被独占，值还加密。所以只能开窗口问页面。
- **令牌前缀有 `mobile:` 和 `pc:` 两种**。App 内嵌前端用前者，网页版用后者。插件两种都试，验证通过哪个就用哪个。

## 致谢

协议细节来自 [magpie-mCloud](https://github.com/baijiu666/magpie-mCloud)（MIT）。本插件是该协议在 DSH `llm` 适配器接口上的重写实现，不是拷贝。

## License

MIT
