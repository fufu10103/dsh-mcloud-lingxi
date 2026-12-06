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

两种方式，任选一种。

### 手机号登录（推荐）

```
/mcloud-login
```

会弹出一个浏览器窗口。插件会自动按掉「当前登录已失效」的提示，切到手机号表单。输入手机号、点获取验证码、填短信验证码。登录成功后插件自己抓到令牌、关窗、删掉临时配置目录。

窗口开在**插件运行的这台机器**上，不是你看面板的那台。需要 Chrome 或 Edge——Firefox 和 Safari 不走 Chrome DevTools 协议，用不了这条路径。

### 粘贴令牌

从云盘登录响应里取 `Basic …` 那一整条，粘到 **Settings → Models →「移动云盘灵犀」** 的 API Key 输入框。

设置页只接受可打印 ASCII，所以也可以只粘 Base64 部分，或者 `mobile:手机号:令牌` 三段式。

令牌以 DSH 凭据引用的形式保存，不写进 `cordis.patch.yml`，界面上也不回显。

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
| `MCLOUD_PERSONAL_BASE` | `https://personal-kd-njs.yun.139.com` | 云盘上传 |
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
