# Changelog

## 0.2.0

### 修复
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
- **模态判定**：`src/vision.js` 按上游 `ability` 文案 + 代号/名称特征判定；实测灵犀云端对所有模型统一走服务端视觉，`inputModalities` 对所有对话模型声明 `['text','image']`。

### 说明
- 倍率上游未提供（`tokenRatio` 为 null），仅 `modelRatios` 配置时显示。
- 上下文取上游 `maxInputLength`（当前轮字符上限）。
