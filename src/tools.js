/**
 * Tool calling over a gateway that has no tool protocol.
 *
 * The 灵犀 endpoint carries no `tools`, `tool_choice` or `tool_calls` field —
 * its only tool vocabulary is a one-way display block the server sends down.
 * Tool use is therefore negotiated in text: the available schemas are written
 * into the prompt as a manual, the model is asked to answer with a
 * `<tool_call>{"name":…,"arguments":{…}}</tool_call>` marker, and this module
 * turns that marker back into the standard `tool-call` blocks DSH already
 * understands.
 *
 * Because the manual lives in the prompt, the marker can arrive split across
 * stream increments. {@link createMarkerSplitter} is what keeps a half-written
 * marker from reaching the transcript as visible text.
 */

export const MARKER_OPEN = '<tool_call>'
export const MARKER_CLOSE = '</tool_call>'

const WRAPPER_PATTERN = /<\/?tool_calls\s*>/gi
const TOOL_CALL_PATTERN = /<tool_call(\s[^>]*)?>\s*([\s\S]*?)\s*<\/tool_call>/g
const TOOL_CALL_OPEN_PATTERN = /<tool_call(\s[^>]*)?>\s*([\s\S]*)$/
const INVOKE_PATTERN = /<invoke(\s[^>]*)?>\s*([\s\S]*?)\s*<\/invoke>/g
const PARAMETER_PATTERN = /<parameter(\s[^>]*)?>\s*([\s\S]*?)\s*<\/parameter>/g
const BROKEN_MARKUP_PATTERN = /<\/?(?:arg_value|DSML|invoke|parameter)\b/i

/** What to re-ask when a turn produced tool-shaped noise instead of a call. */
export const TOOL_CALL_REMINDER =
  '上一轮没有给出可执行的工具调用。请只输出 <tool_call>{"name":"工具名","arguments":{}}</tool_call> 这一种标记，不要用其他标签。'

/**
 * Write the tool manual that goes into the prompt.
 *
 * @param tools the active tool schemas.
 * @returns the manual, or an empty string when no tool is available.
 */
export function renderToolManual(tools) {
  if (!Array.isArray(tools) || !tools.length) return ''
  const lines = tools.map((tool) => {
    const parameters = tool.parameters ? JSON.stringify(tool.parameters) : '{"type":"object","properties":{}}'
    return `- ${tool.name}：${String(tool.description ?? '').replace(/\s+/g, ' ')}\n  参数 schema：${parameters}`
  })
  return [
    '## 工具调用',
    '',
    '你可以调用下面这些工具来真正做事。需要动手时，直接输出标记（可以连续多行，每行一个）：',
    `${MARKER_OPEN}{"name":"工具名","arguments":{参数对象}}${MARKER_CLOSE}`,
    '',
    '可用的工具：',
    ...lines,
    '',
    '规则：',
    '1. `arguments` 必须是合法 JSON 对象，字段名严格按上面的 schema，必填项不能缺；',
    '2. 标记原样写出，不要放进代码块、不要转义、不要在标记前后加解释；',
    '3. 一次可以调用多个工具，每行一个标记；',
    '4. 只需要回答、不需要动手时，不要输出标记；',
    '5. 你会拿到形如【工具结果】的回灌内容，据此继续，不要假装自己已经执行过；',
    '6. 只用上面这一种标记，不要使用 DSML、invoke、parameter、arg_value 等标签。',
  ].join('\n')
}

/** Whether a turn's held output looks like a mangled attempt instead of prose. */
export function looksLikeBrokenMarkup(text) {
  return BROKEN_MARKUP_PATTERN.test(String(text ?? ''))
}

/**
 * Split a growing answer so that no partial marker is ever emitted.
 *
 * The stream delivers increments, so at any point the tail may be the first
 * characters of `<tool_call>`. Those characters are held back until they either
 * complete a marker (stop emitting) or turn out to be ordinary text (emit).
 *
 * @param options whether marker holding is on at all.
 * @returns a splitter over the accumulated text.
 */
export function createMarkerSplitter({ enabled = true } = {}) {
  let full = ''
  let emitted = 0
  let markerIndex = -1

  const isMarkerPrefix = (tail) =>
    MARKER_OPEN.startsWith(tail)
    || '<tool_call'.startsWith(tail)
    || '<tool_calls>'.startsWith(tail)
    || '<invoke'.startsWith(tail)

  return {
    push(accumulated) {
      full = String(accumulated ?? '')
      if (!enabled) {
        if (full.length <= emitted) return ''
        const delta = full.slice(emitted)
        emitted = full.length
        return delta
      }
      if (markerIndex < 0) {
        const candidates = [MARKER_OPEN, '<tool_call', '<tool_calls>', '<invoke']
          .map((marker) => full.indexOf(marker))
          .filter((index) => index >= 0)
        if (candidates.length) markerIndex = Math.min(...candidates)
      }
      let safeEnd = markerIndex >= 0 ? markerIndex : full.length
      if (markerIndex < 0) {
        for (let length = 1; length <= Math.min(MARKER_OPEN.length - 1, safeEnd); length++) {
          if (isMarkerPrefix(full.slice(safeEnd - length))) {
            safeEnd -= length
            break
          }
        }
      }
      if (safeEnd <= emitted) return ''
      const delta = full.slice(emitted, safeEnd)
      emitted = safeEnd
      return delta
    },
    flush() {
      const safeEnd = enabled && markerIndex >= 0 ? markerIndex : full.length
      if (safeEnd <= emitted) return ''
      const delta = full.slice(emitted, safeEnd)
      emitted = safeEnd
      return delta
    },
    get text() {
      return full
    },
  }
}

function attributeOf(attributes, name) {
  if (!attributes) return ''
  const pattern = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i')
  const match = pattern.exec(attributes)
  return match ? match[1] ?? match[2] ?? '' : ''
}

function parseJsonObject(text) {
  const source = String(text ?? '').trim()
  const attempt = (candidate) => {
    try {
      const value = JSON.parse(candidate)
      return value && typeof value === 'object' && !Array.isArray(value) ? value : null
    } catch {
      return null
    }
  }
  return attempt(source) ?? attempt(source.match(/\{[\s\S]*\}/)?.[0] ?? '')
}

function parameterValue(text) {
  const source = String(text ?? '').trim()
  if (!source) return ''
  if (/^(?:\{|\[|true$|false$|null$|-?\d)/.test(source)) {
    try {
      return JSON.parse(source)
    } catch {
      return source
    }
  }
  return source
}

function stripMarkup(text) {
  return String(text ?? '')
    .replace(TOOL_CALL_PATTERN, '')
    .replace(INVOKE_PATTERN, '')
    .replace(WRAPPER_PATTERN, '')
    .replace(/```[a-zA-Z0-9_-]*\s*```/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/**
 * Extract the tool calls one answer asked for.
 *
 * Names the active set does not declare are reported as rejected rather than
 * silently dropped: the model asked for something, and the turn should say so.
 *
 * @param text the complete answer.
 * @param tools the active tool schemas.
 * @returns the calls, the prose with markers removed, and rejections.
 */
export function extractToolCalls(text, tools) {
  const source = String(text ?? '')
  const names = new Set((tools ?? []).map((tool) => tool?.name).filter(Boolean))
  if (!names.size || (!source.includes('<tool_call') && !source.includes('<invoke'))) {
    return { calls: [], text: stripMarkup(source), rejected: [] }
  }

  const calls = []
  const rejected = []
  const addCall = (name, argumentValue) => {
    const resolved = String(name ?? '').trim()
    if (!names.has(resolved)) {
      rejected.push(`${resolved || '(无名)'} 不在当前可用工具里`)
      return
    }
    const argumentsJson = typeof argumentValue === 'string' ? argumentValue : JSON.stringify(argumentValue ?? {})
    try {
      const parsed = JSON.parse(argumentsJson)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object')
    } catch {
      rejected.push(`${resolved}：arguments 不是合法的 JSON 对象`)
      return
    }
    calls.push({ id: `mcloud_${calls.length + 1}_${Math.random().toString(36).slice(2, 8)}`, name: resolved, arguments: argumentsJson })
  }

  const parseInvoke = (attributes, body, fallbackName = '') => {
    const name = attributeOf(attributes, 'name') || fallbackName
    const argumentsObject = {}
    let parameters = 0
    PARAMETER_PATTERN.lastIndex = 0
    let parameterMatch
    while ((parameterMatch = PARAMETER_PATTERN.exec(body))) {
      const parameterName = attributeOf(parameterMatch[1], 'name')
      if (!parameterName) continue
      argumentsObject[parameterName] = parameterValue(parameterMatch[2])
      parameters++
    }
    if (parameters) {
      addCall(name, argumentsObject)
      return
    }
    const parsed = parseJsonObject(body)
    if (parsed) {
      addCall(name || parsed.name || parsed.tool, parsed.arguments ?? parsed.args ?? parsed.parameters ?? parsed)
      return
    }
    rejected.push(`${name || '(无名)'}：调用内容无法解析`)
  }

  let remaining = source.replace(WRAPPER_PATTERN, '')
  remaining = remaining.replace(TOOL_CALL_PATTERN, (_full, attributes, body) => {
    const attributeName = attributeOf(attributes, 'name')
    if (/<invoke\b/i.test(body)) {
      INVOKE_PATTERN.lastIndex = 0
      let invokeMatch
      while ((invokeMatch = INVOKE_PATTERN.exec(body))) parseInvoke(invokeMatch[1], invokeMatch[2], attributeName)
      return ''
    }
    const parsed = parseJsonObject(body)
    if (!parsed) {
      rejected.push(`${attributeName || '(无名)'}：调用内容不是合法 JSON：${String(body ?? '').trim().slice(0, 120)}`)
      return ''
    }
    const name = parsed.name || parsed.tool || parsed.function?.name || attributeName
    addCall(name, parsed.arguments ?? parsed.args ?? parsed.parameters ?? parsed.function?.arguments ?? parsed)
    return ''
  })

  remaining = remaining.replace(INVOKE_PATTERN, (_full, attributes, body) => {
    parseInvoke(attributes, body)
    return ''
  })

  // A marker whose closing tag never arrived is still an intent worth honouring.
  const unclosed = TOOL_CALL_OPEN_PATTERN.exec(remaining)
  if (unclosed) {
    const parsed = parseJsonObject(unclosed[2])
    if (parsed) {
      addCall(parsed.name || parsed.tool || attributeOf(unclosed[1], 'name'), parsed.arguments ?? parsed.args ?? parsed)
    }
    remaining = remaining.replace(unclosed[0], '')
  }

  return { calls, text: stripMarkup(remaining), rejected }
}
