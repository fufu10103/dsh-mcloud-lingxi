/**
 * Frame reading for the 灵犀 chat stream.
 *
 * The stream is one `data: {…}` JSON object per line. Two facts about it drive
 * everything here: `outContent` and `reasoningContent` are **increments**, not
 * a running total, so dropping a frame loses characters mid-word; and a failure
 * can arrive as HTTP 200 with `success:false` inside the stream, so the status
 * code alone never proves the turn worked.
 */

export const OVER_LIMIT_CODE = '10030301'
export const AUTH_CODE = '01000002'
export const MODEL_UNAVAILABLE_CODE = '01000001'

const NON_ERROR_MESSAGES = /^(请求成功|成功|success|ok)$/i
const IDEA_CARD_COMMANDS = new Set(['036', '021'])
const IDEA_CARD_COPY = /推荐以下功能|为您推荐|为你推荐|功能推荐/

function leadCopyText(leadCopy) {
  if (!leadCopy) return ''
  if (typeof leadCopy === 'string') return leadCopy.trim()
  if (typeof leadCopy !== 'object') return ''
  const text = leadCopy.promptCopy || leadCopy.titleCopy || leadCopy.content || ''
  return typeof text === 'string' ? text.trim() : ''
}

function meaningfulError(errorText) {
  const trimmed = typeof errorText === 'string' ? errorText.trim() : ''
  if (!trimmed) return ''
  if (NON_ERROR_MESSAGES.test(trimmed)) return ''
  return trimmed
}

/**
 * Interpret one stream line.
 *
 * @param payload the text after `data:`, or the whole line for a bare frame.
 * @returns the increment this frame carries, plus any terminal signal.
 */
export function parseFrame(payload) {
  const text = String(payload ?? '').trim()
  if (!text) return { skip: true }
  if (text === '[DONE]') return { done: true }
  if (!text.startsWith('{')) return { text }

  let frame
  try {
    frame = JSON.parse(text)
  } catch {
    return { skip: true }
  }
  if (frame && frame.success === false) {
    return {
      error: String(frame.message || frame.msg || frame.code || '上游返回失败'),
      code: String(frame.code ?? ''),
    }
  }

  const data = frame?.data
  if (!data) return { skip: true }
  const flow = data.flowResult || {}

  const reasoning = typeof flow.reasoningContent === 'string' ? flow.reasoningContent : ''
  let content = typeof flow.outContent === 'string' ? flow.outContent : ''
  if (!content && typeof data.content === 'string') content = data.content
  if (!content && typeof data.text === 'string') content = data.text

  const copy = leadCopyText(data.leadCopy)
  const outputCommand = String(
    typeof data.outputCommand === 'string' ? data.outputCommand : data.outputCommand?.command ?? '',
  )
  const finished = flow.finishReason === 'stop' || data.finishReason === 'stop' || !!data.isTypeWriteEnd
  // A routing card answers with `outputCommand` and no prose. Reported
  // separately from an error, because the turn still cost nothing to retry.
  const ideaCard = !content.trim()
    && !reasoning.trim()
    && (IDEA_CARD_COMMANDS.has(outputCommand) || IDEA_CARD_COPY.test(copy))

  return {
    text: content,
    reasoning,
    done: finished,
    ideaCard,
    copy,
    outputCommand,
    model: typeof flow.modelType === 'string' ? flow.modelType : '',
    error: meaningfulError(flow.errorMessage),
    sessionId: data.sessionId,
    dialogueId: data.dialogueId,
  }
}

/**
 * Read one SSE body, yielding each data line as it arrives.
 *
 * A generator rather than a callback because the caller streams deltas to the
 * UI between reads: yielding lets the consumer publish what it already has
 * while the socket is still open, instead of after the whole answer landed.
 *
 * @param body the response body stream.
 * @yields one decoded frame payload at a time.
 */
export async function* readSse(body) {
  if (!body) return
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  const frames = []
  const handleLine = (line) => {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith(':') || trimmed.startsWith('event:')
      || trimmed.startsWith('id:') || trimmed.startsWith('retry:')) return
    frames.push(trimmed.startsWith('data:') ? trimmed.slice(5).trim() : trimmed)
  }
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split(/\r?\n/)
      buffer = lines.pop() ?? ''
      for (const line of lines) handleLine(line)
      while (frames.length) yield frames.shift()
    }
    if (buffer.trim()) handleLine(buffer)
    while (frames.length) yield frames.shift()
  } finally {
    // Release the socket when the consumer stops early, so an aborted turn does
    // not leave the upstream stream open.
    reader.cancel().catch(() => {})
    try {
      reader.releaseLock()
    } catch {
      /* already released */
    }
  }
}

/**
 * Estimate the token count of one text, CJK-weighted.
 *
 * The gateway reports no usage figure, so this is the only per-turn number the
 * token meter can show. It is an estimate and is labelled as one.
 */
export function estimateTokens(text) {
  const source = String(text ?? '')
  let cjk = 0
  for (let index = 0; index < source.length; index++) {
    const code = source.charCodeAt(index)
    if ((code >= 0x3400 && code <= 0x9fff) || (code >= 0xf900 && code <= 0xfaff)) cjk++
  }
  return Math.round(cjk + (source.length - cjk) / 4)
}
