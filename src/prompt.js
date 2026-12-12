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
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return String(content)
  const parts = []
  for (const block of content) {
    if (!block || typeof block !== 'object') continue
    if (block.type === 'text' && typeof block.text === 'string') parts.push(block.text)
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
 * Build the earlier-turn history text for the `prompt` slot.
 *
 * @param messages the full conversation, oldest first.
 * @param options history budget in characters.
 * @returns the history text, marker-prefixed when trimmed.
 */
export function buildHistoryText(messages, { budget = HISTORY_BUDGET } = {}) {
  const rendered = renderedMessages(messages)
  const lastUserId = (Array.isArray(messages) ? messages : []).findLastIndex(
    (message) => message?.role === 'user' && message.role !== 'system',
  )
  // Everything before the current turn is history; the current turn starts at
  // the last user message.
  const cutoff = lastUserId < 0 ? rendered.length : Math.max(0, lastUserId)
  const history = rendered.slice(0, cutoff)
  if (!history.length) return ''
  const joined = history.join(MESSAGE_SEPARATOR)
  const limit = Math.max(1, Number(budget) || HISTORY_BUDGET)
  if (joined.length <= limit) return joined
  const available = Math.max(0, limit - HISTORY_OMITTED_MARK.length - MESSAGE_SEPARATOR.length)
  if (!available) return HISTORY_OMITTED_MARK.slice(0, limit)
  return `${HISTORY_OMITTED_MARK}${MESSAGE_SEPARATOR}${history.join(MESSAGE_SEPARATOR).slice(-available)}`
}

/**
 * Build the current turn for the `dialogue` slot: from the last user message
 * to the end, which is what the server length-checks and what its intent router
 * reads.
 *
 * @param messages the full conversation, oldest first.
 * @param options dialogue budget in characters.
 * @returns the current-turn text.
 */
export function buildDialogueText(messages, { budget = 20_000 } = {}) {
  const list = Array.isArray(messages) ? messages : []
  const lastUserId = list.findLastIndex((message) => message?.role === 'user')
  const slice = lastUserId < 0 ? list : list.slice(lastUserId)
  const rendered = renderedMessages(slice)
  // A trailing tool result with no closing user text would be read as an
  // unfinished request; name the ask explicitly so the model continues.
  const last = list.at(-1)
  if (last && last.role === 'tool') rendered.push('用户：请根据上面的工具结果继续。')
  if (!rendered.length) return ''
  return fit(rendered, Math.max(1, Number(budget) || 20_000)).join(MESSAGE_SEPARATOR)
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
