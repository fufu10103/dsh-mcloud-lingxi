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

/**
 * 中文叙述式工具调用标记（`【工具调用 name=…】{…}`）。
 *
 * 历史里曾经把上一轮的工具调用渲染成这种叙述文本（见 prompt.js），模型会照抄
 * 它看到的格式，所以解析器必须同时认这一种；否则整段调用会被当成正文泄漏到
 * 对话里（README「输出问题」）。这是兜底，不是推荐格式——推荐格式仍是
 * `<tool_call>…</tool_call>`。
 */
export const CJK_MARKER_OPEN = '【工具调用'
const CJK_CALL_PATTERN = /【工具调用\s+name\s*=\s*([^】]*)】\s*/g

const WRAPPER_PATTERN = /<\/?tool_calls\s*>/gi
const TOOL_CALL_PATTERN = /<tool_call(\s[^>]*)?>\s*([\s\S]*?)\s*<\/tool_call>/g
const TOOL_CALL_OPEN_PATTERN = /<tool_call(\s[^>]*)?>\s*([\s\S]*)$/
const INVOKE_PATTERN = /<invoke(\s[^>]*)?>\s*([\s\S]*?)\s*<\/invoke>/g
const PARAMETER_PATTERN = /<parameter(\s[^>]*)?>\s*([\s\S]*?)\s*<\/parameter>/g
const BROKEN_MARKUP_PATTERN = /<\/?(?:arg_value|DSML|invoke|parameter)\b|【工具调用/i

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
    '7. 严禁把工具调用写成「【工具调用 name=…】」或「【工具结果】」这类叙述文字；调用一律用 <tool_call> 标记。',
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
 * characters of `<tool_call>` (or of the tolerated `【工具调用`). Those
 * characters are held back until they either complete a marker (stop emitting)
 * or turn out to be ordinary text (emit).
 *
 * @param options whether marker holding is on at all.
 * @returns a splitter over the accumulated text.
 */
export function createMarkerSplitter({ enabled = true } = {}) {
  let full = ''
  let emitted = 0
  let markerIndex = -1
  /** Marker offsets already proven to be prose; never lock onto them again. */
  const released = new Set()
  /** A real marker is followed by a JSON body or a closing tag soon. */
  const looksLikeRealMarker = (text, index) => {
    const tail = text.slice(index)
    return tail.includes('{') || tail.includes('</')
  }

  const isMarkerPrefix = (tail) =>
    MARKER_OPEN.startsWith(tail)
    || '<tool_call'.startsWith(tail)
    || '<tool_calls>'.startsWith(tail)
    || '<invoke'.startsWith(tail)
    || CJK_MARKER_OPEN.startsWith(tail)
    || '<|DSML'.startsWith(tail)
    || '<｜DSML'.startsWith(tail)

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
        const candidates = [MARKER_OPEN, '<tool_call', '<tool_calls>', '<invoke', CJK_MARKER_OPEN, '<|DSML', '<｜DSML']
          .map((marker) => full.indexOf(marker))
          .filter((index) => index >= 0 && !released.has(index))
        if (candidates.length) markerIndex = Math.min(...candidates)
      }
      // A candidate that grows into ordinary prose (e.g. the model explaining
      // 【工具调用】) must be released instead of holding the rest forever.
      if (markerIndex >= 0 && full.length - markerIndex > 48 && !looksLikeRealMarker(full, markerIndex)) {
        released.add(markerIndex)
        markerIndex = -1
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
      // Never swallow prose that merely mentions a marker.
      if (enabled && markerIndex >= 0 && !looksLikeRealMarker(full, markerIndex)) markerIndex = -1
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

/**
 * 从 `startIndex`（必须指向 `{`）开始取一个配平的 JSON 对象子串。
 *
 * 中文叙述式标记后面的参数是裸 JSON，可能是多行、含嵌套对象，用正则的懒惰量词
 * 会截断。这里按括号配平扫描，字符串里的括号不计入。
 *
 * @param source 完整文本。
 * @param startIndex 左花括号的下标。
 * @returns 配平的 JSON 子串，取不到返回空串。
 */
function balancedJsonAt(source, startIndex) {
  if (startIndex < 0 || source[startIndex] !== '{') return ''
  let depth = 0
  let inString = false
  let escaped = false
  for (let index = startIndex; index < source.length; index++) {
    const ch = source[index]
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') inString = true
    else if (ch === '{' || ch === '[') depth++
    else if (ch === '}' || ch === ']') {
      depth--
      if (depth === 0) return source.slice(startIndex, index + 1)
    }
  }
  return ''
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
    .replace(/<\|DSML\|[^>]*>/gi, '')
    .replace(/【工具调用\s+name\s*=[^】]*】\s*(?:\{[\s\S]*?\})?/g, '')
    .replace(/```[a-zA-Z0-9_-]*\s*```/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Escape one literal for use inside a RegExp. */
function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Normalise DeepSeek's native DSML markup into a stable shape.
 *
 * Models sometimes emit `<｜DSML｜invoke …>` (fullwidth bars, or with spaces
 * between the bars) as plain text. Normalising first lets one set of regexes
 * handle every spelling.
 */
function normalizeDsml(text) {
  return String(text)
    .replace(/｜/g, '|')
    .replace(/\s*\|\s*/g, '|')
    .replace(/\|\|\s*DSML\s*\|\|/gi, '|DSML|')
    .replace(/\|\s*DSML\s*\|/gi, '|DSML|')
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
  const raw = String(text ?? '')
  const isDsml = /DSML/i.test(raw)
  const source = isDsml ? normalizeDsml(raw) : raw
  const names = new Set((tools ?? []).map((tool) => tool?.name).filter(Boolean))
  // 有些模型会把调用写成「工具名: {json}」（如 `glob: {"pattern":"**/*.png"}`）。
  // 这里预先探测一下，避免被下面的快速返回短路掉。
  const hasInlineCall = [...names].some((name) => new RegExp(`^\\s*${escapeRegExp(name)}\\s*:\\s*\\{`, 'm').test(source))
  if (!names.size
    || (!source.includes('<tool_call')
      && !source.includes('<invoke')
      && !source.includes(CJK_MARKER_OPEN)
      && !hasInlineCall
      && !isDsml)) {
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

  // 兼容中文叙述式调用（【工具调用 name=X】{json}）：历史曾用这种格式，模型会照抄。
  for (;;) {
    CJK_CALL_PATTERN.lastIndex = 0
    const cjk = CJK_CALL_PATTERN.exec(remaining)
    if (!cjk) break
    const name = (cjk[1] || '').trim()
    const jsonStart = remaining.indexOf('{', CJK_CALL_PATTERN.lastIndex)
    const body = jsonStart >= 0 ? balancedJsonAt(remaining, jsonStart) : ''
    const parsed = body ? parseJsonObject(body) : null
    if (parsed) {
      addCall(name || parsed.name || parsed.tool, parsed.arguments ?? parsed.args ?? parsed.parameters ?? parsed)
    } else {
      rejected.push(`${name || '(无名)'}：调用内容不是合法 JSON`)
    }
    const cutEnd = jsonStart >= 0 && body ? jsonStart + body.length : cjk.index + cjk[0].length
    remaining = remaining.slice(0, cjk.index) + remaining.slice(cutEnd)
  }

  // 兼容「工具名: {json}」这种内联写法。只认当前可用工具名 + 合法 JSON 对象，
  // 避免把普通叙述（尤其带冒号的句子）误判成工具调用。
  const keptLines = []
  for (const line of remaining.split('\n')) {
    const inline = /^\s*([A-Za-z_][A-Za-z0-9_.-]*)\s*:\s*(\{.*\})\s*$/.exec(line)
    if (inline && names.has(inline[1])) {
      const parsed = parseJsonObject(inline[2])
      if (parsed) {
        addCall(inline[1], parsed.arguments ?? parsed.args ?? parsed.parameters ?? parsed)
        continue
      }
    }
    keptLines.push(line)
  }
  remaining = keptLines.join('\n')

  // DSML: DeepSeek's native tool markup, sometimes emitted as plain text.
  const DSML_INVOKE = /<\|DSML\|invoke\s+name="([^"]*)"[^>]*>([\s\S]*?)<\/\|DSML\|invoke>/gi
  let dsmlInvoke
  while ((dsmlInvoke = DSML_INVOKE.exec(remaining))) {
    const name = (dsmlInvoke[1] || '').trim()
    const body = dsmlInvoke[2] || ''
    const args = {}
    const DSML_PARAM = /<\|DSML\|parameter\s+name="([^"]*)"[^>]*>([\s\S]*?)<\/\|DSML\|parameter>/gi
    let param
    while ((param = DSML_PARAM.exec(body))) args[param[1]] = parameterValue(param[2])
    const keys = Object.keys(args)
    if (keys.length === 1 && args.arguments && typeof args.arguments === 'object') {
      // DSML wraps the whole argument object in one `arguments` parameter.
      addCall(name, args.arguments)
    } else if (keys.length) {
      addCall(name, args)
    } else {
      const parsed = parseJsonObject(body)
      if (parsed) addCall(name || parsed.name, parsed.arguments ?? parsed.args ?? parsed)
      else rejected.push(`${name || '(无名)'}：DSML 参数无法解析`)
    }
    remaining = remaining.replace(dsmlInvoke[0], '')
  }
  remaining = remaining.replace(/<\|DSML\|calls>[\s\S]*?<\/\|DSML\|calls>/gi, '')
  remaining = remaining.replace(/<\|DSML\|[^>]*>/gi, '')

  return { calls, text: stripMarkup(remaining), rejected }
}
