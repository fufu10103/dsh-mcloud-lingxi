/**
 * Turn a DSH conversation into the two text slots the gateway accepts.
 *
 * The gateway splits a request into `dialogue` (the current turn) and `prompt`
 * (everything that precedes it). The split is not cosmetic: `dialogue` is
 * length-checked against the model's `maxInputLength` and slows down linearly
 * with size, while `prompt` has no such check and stays fast. History therefore
 * belongs in `prompt`, and only the current turn sits in `dialogue`.
 *
 * Two further upstream behaviours shape this module. `prompt` text reaches the
 * model as user-role content, so it can add room but never authority. And a
 * server-side intent router reads `dialogue` alone, answering a cloud-disk
 * command with a feature card instead of prose; keeping history out of
 * `dialogue` keeps that router on the current turn only.
 */

/** No history limit is enforced upstream; this keeps one request inside sane memory. */
export const HISTORY_BUDGET = 400_000
/** Marker left behind when history had to be trimmed from its earliest end. */
export const HISTORY_OMITTED_MARK = '…[更早的历史已省略]…'
const MESSAGE_SEPARATOR = '\n\n'
const TRUNCATION_MARK = '\n…[内容已截断]…\n'

/** Drop DSH-injected `<system-reminder>…</system-reminder>` spans from text. */
export function stripSystemReminders(text) {
  return String(text ?? '')
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/gi, '')
    .trim()
}

/**
 * Render one content block list as plain text.
 *
 * Images and files collapse to placeholders: their bytes travel beside this
 * text as cloud-disk attachments for the current turn only, so history keeps
 * a marker rather than re-uploading them every round.
 *
 * @param content the message's blocks.
 * @returns the plain-text projection.
 */
export function contentToText(content) {
  if (content == null) return ''
  if (typeof content === 'string') return stripSystemReminders(content)
  if (!Array.isArray(content)) return String(content)
  const parts = []
  for (const block of content) {
    if (!block || typeof block !== 'object') continue
    if (block.type === 'text' && typeof block.text === 'string') {
      const cleaned = stripSystemReminders(block.text)
      if (cleaned) parts.push(cleaned)
    }
    else if (block.type === 'reasoning') continue
    else if (block.type === 'image') parts.push('[图片]')
    else if (block.type === 'file') parts.push(`[文件 ${block.attachment?.name || '未命名'}]`)
    else if (block.type === 'tool-call') {
      // 历史里必须用「规范格式」写回工具调用：模型会照抄它看到的格式，而解析器
      // 只认 <tool_call>。写成【工具调用 name=…】会让模型学错格式、把调用当正文
      // 输出（README「输出问题」）。arguments 可能是 JSON 字符串或对象，两种都接。
      const args = typeof block.arguments === 'string'
        ? block.arguments
        : JSON.stringify(block.arguments ?? {})
      parts.push(`<tool_call>{"name":${JSON.stringify(block.name)},"arguments":${args || '{}'}}</tool_call>`)
    }
  }
  return parts.join('\n')
}

/**
 * Render one message as one labelled paragraph.
 *
 * @param message a durable or request-only message.
 * @returns its text, or an empty string for a message with nothing to say.
 */
export function renderMessage(message) {
  const role = String(message?.role ?? '')
  const text = contentToText(message?.content)
  if (role === 'user') return text ? `用户：${text}` : ''
  if (role === 'assistant') return text ? `助手：${text}` : ''
  if (role === 'tool') {
    const suffix = message?.isError ? '（失败）' : ''
    return `【工具结果${suffix}】\n${text || '（空）'}`
  }
  if (role === 'developer') return text ? `【工具集变更】${text}` : ''
  return text
}

function truncate(text, maxLength) {
  if (text.length <= maxLength) return text
  const available = Math.max(0, maxLength - TRUNCATION_MARK.length)
  const head = Math.ceil(available * 0.6)
  const tail = Math.max(0, available - head)
  return `${text.slice(0, head)}${TRUNCATION_MARK}${tail ? text.slice(-tail) : ''}`
}

/** Join rendered entries and keep their total under `budget`, newest first. */
function fit(entries, budget) {
  const kept = []
  let total = 0
  for (let index = entries.length - 1; index >= 0; index--) {
    const entry = entries[index]
    const added = entry.length + (kept.length ? MESSAGE_SEPARATOR.length : 0)
    if (total + added > budget) {
      // A single oversized message still gets in, truncated, when nothing else
      // was kept: dropping the newest message would drop the answer.
      if (!kept.length && budget > 200) {
        kept.push(truncate(entry, budget))
        total = budget
      }
      break
    }
    kept.push(entry)
    total += added
  }
  return kept.reverse()
}

function renderedMessages(messages) {
  const list = Array.isArray(messages) ? messages : []
  return list
    .filter((message) => message && message.role && message.role !== 'system')
    .map((message) => renderMessage(message))
    .filter(Boolean)
}

/**
 * Whether one message carries real user content: text after reminders, or an
 * image/file attachment we still need to upload.
 *
 * DSH 0.3 injects `<system-reminder>` spans as user-role messages, so "the last
 * user message" is not necessarily the user's own turn.
 */
function hasRealUserContent(message) {
  const content = message?.content
  if (typeof content === 'string') return stripSystemReminders(content).length > 0
  if (!Array.isArray(content)) return false
  return content.some((block) => {
    if (!block || typeof block !== 'object') return false
    if (block.type === 'image' || block.type === 'file') return Boolean(block.attachment)
    if (block.type === 'text') return stripSystemReminders(block.text).length > 0
    return false
  })
}

/** Index of the user message that starts the current turn (skips reminder-only ones). */
export function currentTurnStartIndex(messages) {
  const list = Array.isArray(messages) ? messages : []
  for (let index = list.length - 1; index >= 0; index--) {
    const message = list[index]
    if (message?.role !== 'user') continue
    if (hasRealUserContent(message)) return index
  }
  return -1
}

/** Render non-system messages together with their original indices. */
function renderedWithIndex(messages) {
  const list = Array.isArray(messages) ? messages : []
  const out = []
  for (let index = 0; index < list.length; index++) {
    const message = list[index]
    if (!message || !message.role || message.role === 'system') continue
    const text = renderMessage(message)
    if (text) out.push({ index, text })
  }
  return out
}

/**
 * Build the earlier-turn history text for the `prompt` slot.
 *
 * @param messages the full conversation, oldest first.
 * @param options history budget in characters.
 * @returns the history text, marker-prefixed when trimmed.
 */
export function buildHistoryText(messages, { budget = HISTORY_BUDGET } = {}) {
  const entries = renderedWithIndex(messages)
  const start = currentTurnStartIndex(messages)
  const history = start < 0 ? [] : entries.filter((entry) => entry.index < start).map((entry) => entry.text)
  if (!history.length) return ''
  const joined = history.join(MESSAGE_SEPARATOR)
  const limit = Math.max(1, Number(budget) || HISTORY_BUDGET)
  if (joined.length <= limit) return joined
  const available = Math.max(0, limit - HISTORY_OMITTED_MARK.length - MESSAGE_SEPARATOR.length)
  if (!available) return HISTORY_OMITTED_MARK.slice(0, limit)
  return `${HISTORY_OMITTED_MARK}${MESSAGE_SEPARATOR}${history.join(MESSAGE_SEPARATOR).slice(-available)}`
}

/** Whether this model call continues a turn that already has an assistant reply. */
export function isContinuationTurn(messages) {
  const list = Array.isArray(messages) ? messages : []
  const start = currentTurnStartIndex(list)
  if (start < 0) return false
  for (let index = start + 1; index < list.length; index++) {
    if (list[index]?.role === 'assistant') return true
  }
  return false
}

/**
 * Build the current turn for the `dialogue` slot.
 *
 * Only the user's own words belong here. Assistant replies and tool results
 * must not be folded into `dialogue`: the gateway shows `dialogue` as the user
 * message, so re-sending them made every step look like one huge user turn.
 *
 * @param messages the full conversation, oldest first.
 * @param options dialogue budget in characters.
 * @returns the current-turn text.
 */
export function buildDialogueText(messages, { budget = 20_000 } = {}) {
  const list = Array.isArray(messages) ? messages : []
  const start = currentTurnStartIndex(list)
  if (start < 0) return ''
  const entries = []
  for (let index = start; index < list.length; index++) {
    const message = list[index]
    if (message?.role !== 'user' || !hasRealUserContent(message)) continue
    const text = renderMessage(message)
    if (text) entries.push(text)
  }
  if (!entries.length) {
    // A reminder-only turn still needs an ask; fall back to the latest prose.
    const rendered = renderedWithIndex(messages)
    const last = rendered.at(-1)
    if (last) entries.push(last.text)
  }
  if (!entries.length) return ''
  return fit(entries, Math.max(1, Number(budget) || 20_000)).join(MESSAGE_SEPARATOR)
}

/**
 * Build the `dialogue` for a continuation step: only the tool results that
 * arrived after the previous assistant reply, plus a short continue hint.
 * The upstream session already holds the question and earlier steps, so
 * nothing else needs re-sending.
 *
 * @param messages the full conversation, oldest first.
 * @param options dialogue budget in characters.
 * @returns the continuation text, or an empty string when there is no new result.
 */
export function buildContinuationText(messages, { budget = 20_000 } = {}) {
  const list = Array.isArray(messages) ? messages : []
  const start = currentTurnStartIndex(list)
  if (start < 0) return ''
  let lastAssistant = -1
  for (let index = list.length - 1; index > start; index--) {
    if (list[index]?.role === 'assistant') { lastAssistant = index; break }
  }
  if (lastAssistant < 0) return ''
  const entries = []
  for (let index = lastAssistant + 1; index < list.length; index++) {
    if (list[index]?.role !== 'tool') continue
    const text = renderMessage(list[index])
    if (text) entries.push(text)
  }
  if (!entries.length) return ''
  entries.push('用户：请根据上面的工具结果继续。')
  return fit(entries, Math.max(1, Number(budget) || 20_000)).join(MESSAGE_SEPARATOR)
}

/**
 * Assemble the `prompt` slot: system text, the tool manual, then history, then
 * any corrective reminder for this retry.
 *
 * @param options the four parts.
 * @returns the joined prompt.
 */
export function buildPromptText({ systemText = '', toolManual = '', historyText = '', reminderText = '' } = {}) {
  return [String(systemText).trim(), String(toolManual).trim(), String(historyText).trim(), String(reminderText).trim()]
    .filter(Boolean)
    .join(MESSAGE_SEPARATOR)
}
