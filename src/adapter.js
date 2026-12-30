/**
 * The DSH LLM adapter for 移动云盘「灵犀」.
 *
 * `ctx.llm` speaks one vocabulary — durable messages in, `StreamChunk`s out —
 * and every provider translates only its own wire into that vocabulary. This
 * module is that translation for the cloud disk: it assembles the two text
 * slots the gateway wants, opens the SSE turn, turns increments into
 * `text-delta`/`reasoning-delta` chunks, and reports a terminal `finish`.
 *
 * Three of the gateway's behaviours are visible in this file.
 *
 * The **model is account state**, so each model selection and chat request
 * share a per-account queue until the gateway returns response headers.
 *
 * The stream **can fail inside HTTP 200**, so every frame is inspected for
 * `success:false` and the turn is reported as an error even though the socket
 * looked healthy.
 *
 * A turn can **succeed with no content** — an empty stream with no error frame
 * happens under load. That is retried twice before it is reported, because it
 * is a transport hiccup rather than a model answer.
 */

import { LlmAdapter, LlmError, ToolCallId, attributionHeaders } from '@deepseek-ai/dsh-llm'

import { accountModels, ensureActiveModel, ensureUserId, fallbackModels, observeActiveModel, resolveModelCode, runAccountExclusive } from './account.js'
import { authorizationFingerprint, isFailoverError } from './pool.js'
import { estimateTokens, OVER_LIMIT_CODE, parseFrame, readSse } from './protocol.js'
import { buildContinuationText, buildDialogueText, buildHistoryText, buildPromptText, currentTurnStartIndex, isContinuationTurn } from './prompt.js'
import { createMarkerSplitter, extractToolCalls, looksLikeBrokenMarkup, renderToolManual, TOOL_CALL_REMINDER } from './tools.js'
import { collectAttachment, extractCloudFileRefs } from './upload.js'
import { postChat, UpstreamError } from './wire.js'

/**
 * DSH session id (plus request purpose) → upstream 灵犀 `sessionId`.
 *
 * The gateway creates a brand-new cloud conversation whenever `sessionId` is
 * empty, so without this map every model step (and every DSH turn) opened its
 * own conversation in the user's cloud disk.
 */
const upstreamSessions = new Map()
const UPSTREAM_SESSION_LIMIT = 500

function recallUpstreamSession(key) {
  if (!key) return undefined
  const value = upstreamSessions.get(key)
  if (value === undefined) return undefined
  upstreamSessions.delete(key)
  upstreamSessions.set(key, value)
  return value
}

function rememberUpstreamSession(key, sessionId) {
  if (!key || !sessionId) return
  upstreamSessions.delete(key)
  upstreamSessions.set(key, sessionId)
  while (upstreamSessions.size > UPSTREAM_SESSION_LIMIT) {
    const oldest = upstreamSessions.keys().next().value
    if (oldest === undefined) break
    upstreamSessions.delete(oldest)
  }
}

/**
 * The reasoning levels this route offers, and what each one really does.
 *
 * The gateway has no effort parameter: thinking on its wire is one
 * account-level boolean, and the cloud disk app's own "level" is a client-side
 * concept with nothing behind it. Offering four levels that all send the same
 * byte would be a control that lies about what it does.
 *
 * So each level changes something real. `off` withholds the thinking request.
 * The three thinking levels all enable it and add a different depth instruction
 * to the prompt, which is the one lever that does reach the model: thinking
 * length follows the instruction, and an instruction is honest about being an
 * instruction. The levels are therefore ordered by how much deliberation they
 * ask for, not by a wire value that does not exist.
 */
const REASONING_LEVELS = Object.freeze({
  efforts: Object.freeze([
    Object.freeze({ id: 'off', name: '关闭思考', description: '不发思考请求，回答最快' }),
    Object.freeze({ id: 'low', name: '浅思考', description: '思考一次就答，适合简单问题' }),
    Object.freeze({ id: 'medium', name: '思考', description: '默认，按模型能力正常推理' }),
    Object.freeze({ id: 'high', name: '深思考', description: '多验证几步，适合容易出错的问题' }),
    Object.freeze({ id: 'max', name: '最深思', description: '尽量穷举与复核，慢但稳' }),
  ]),
  defaultEffort: 'medium',
})

/**
 * How much deliberation each level asks the model for.
 *
 * These are appended to the system text, never to `dialogue`: the current turn
 * must stay the user's own words, or the gateway's intent router starts reading
 * plugin instructions as a user request.
 */
const DEPTH_INSTRUCTIONS = Object.freeze({
  low: '本轮请精简思考：判断清楚就直接作答，不要反复推演。',
  medium: '',
  high: '本轮请更谨慎地推理：先在内部核对关键前提和边界条件，再给出结论；必要时指出你的不确定之处。',
  max: '本轮请尽量充分推理：列出可能的几种理解，逐一排除，复核计算与事实，再给出最稳妥的答案。',
})

/** The level a caller actually gets, defaulting when it named none. */
export function depthInstructionOf(reasoningEffort) {
  return DEPTH_INSTRUCTIONS[reasoningEffort] ?? ''
}

/** Retry spacing for an empty-but-healthy stream. */
const EMPTY_RETRY_DELAYS_MS = [600, 1500]
const MAX_EMPTY_RETRIES = 2
/** Held tool-marker output is released in chunks this large, so the UI is not silent. */
const HELD_OUTPUT_LIMIT = 64

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function failure(message, code, status) {
  const error = new Error(message)
  error.code = code
  if (status !== undefined) error.status = status
  return error
}

/** Map one upstream failure onto the stable codes consumers route on. */
function normalizeUpstreamError(error) {
  if (error instanceof UpstreamError) {
    if (error.code === '01000002' || error.status === 406) {
      return failure(
        `登录态已失效（${error.code || '406'}）：重新登录移动云盘账号，或在设置里粘一条新的 Basic 令牌`,
        'AUTH',
        401,
      )
    }
    if (error.code === '01000001') {
      return failure('这个账号不能再切到这个模型（01000001），请换一个模型', 'MODEL_UNSUPPORTED', 400)
    }
    if (error.code === OVER_LIMIT_CODE) {
      return failure('这一轮的内容超过了该模型的输入上限（10030301）', 'CONTEXT_WINDOW_EXCEEDED', 400)
    }
    if (error.status === 429) {
      return failure(error.message || '请求过于频繁（429），请稍后再试', 'RATE_LIMIT', 429)
    }
    return failure(error.message, 'UPSTREAM_ERROR', error.status >= 400 ? error.status : 502)
  }
  if (error?.name === 'AbortError') return failure('请求已取消', 'ABORTED')
  // Network-level failures (DNS, reset, timeout) surface as a bare `fetch failed`.
  // Classify them as TRANSPORT so the retry loop and the Host retry policy apply.
  if (error?.name === 'TypeError'
    || /fetch failed|ECONNRESET|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|socket hang up|other side closed|network error/i.test(String(error?.message ?? ''))) {
    return failure(`连接移动云盘网关失败（网络波动）：${String(error?.message ?? error)}`, 'TRANSPORT', 502)
  }
  return error instanceof Error ? error : failure(String(error), 'UNKNOWN')
}

/**
 * One running turn's streamed output.
 *
 * `chunks` accumulates what has been produced since the consumer last drained
 * it; the generator drains it after each network read so deltas reach the UI
 * while the socket is still open. `text` and `reasoning` keep the full literal
 * answer, which later becomes the block bodies and the token estimate.
 */
class TurnStream {
  constructor() {
    this.index = -1
    this.textIndex = -1
    this.reasoningIndex = -1
    this.text = ''
    this.reasoning = ''
    this.model = ''
    this.chunks = []
  }

  startBlock(blockType) {
    this.index += 1
    this.chunks.push({ type: 'block-start', index: this.index, blockType })
    return this.index
  }

  pushText(delta) {
    if (!delta) return
    if (this.textIndex < 0) this.textIndex = this.startBlock('text')
    this.text += delta
    this.chunks.push({ type: 'text-delta', index: this.textIndex, text: delta })
  }

  pushReasoning(delta) {
    if (!delta) return
    if (this.reasoningIndex < 0) this.reasoningIndex = this.startBlock('reasoning')
    this.reasoning += delta
    this.chunks.push({ type: 'reasoning-delta', index: this.reasoningIndex, text: delta })
  }

  closeTextual() {
    if (this.reasoningIndex >= 0) {
      this.chunks.push({ type: 'block-end', index: this.reasoningIndex, block: { type: 'reasoning', text: this.reasoning } })
      this.reasoningIndex = -1
    }
    if (this.textIndex >= 0) {
      this.chunks.push({ type: 'block-end', index: this.textIndex, block: { type: 'text', text: this.text } })
      this.textIndex = -1
    }
  }

  /** Take everything produced so far, leaving the buffer empty. */
  drain() {
    return this.chunks.splice(0, this.chunks.length)
  }
}

/**
 * Run one turn against the gateway.
 *
 * Kept separate from the adapter class so the queue, the retry loop and the
 * chunk translation can be read in one place.
 */
async function* runTurn({ authorization, options, modelCode, thinking, webSearch = true, modelInfo, resolveAttachment, localSessionId }) {
  const messages = options.messages ?? []
  const accountFp = authorizationFingerprint(authorization)
  const sessionKey = localSessionId ? `${accountFp}|${localSessionId}|${options.purpose ?? 'chat'}` : ''
  let upstreamSessionId = recallUpstreamSession(sessionKey) ?? ''
  const tools = options.tools ?? []
  const toolManual = renderToolManual(tools)
  // The depth instruction is what makes the levels differ: the gateway has no
  // effort field, so the only lever that reaches the model is the prompt.
  const depthInstruction = depthInstructionOf(options.reasoningEffort)
  const systemText = [String(options.system ?? '').trim(), depthInstruction].filter(Boolean).join('\n\n')
  // The gateway length-checks `dialogue` against the model's own ceiling and
  // charges latency for its size, so only the current turn goes there.
  const dialogueBudget = modelInfo?.context ? Math.max(2000, Math.floor(modelInfo.context * 0.8)) : 20_000

  let reminderText = ''
  let reminderUsed = false
  let emptyRetries = 0
  let budget = dialogueBudget

  for (let attempt = 0; ; attempt++) {
    if (options.signal?.aborted) throw failure('请求已取消', 'ABORTED')

    const continuation = isContinuationTurn(messages)
    // The upstream session keeps earlier turns, so history only travels when
    // this is a brand-new cloud conversation (first call, or after a restart).
    const historyText = upstreamSessionId ? '' : buildHistoryText(messages)
    const dialogueText = (continuation ? buildContinuationText(messages, { budget }) : '')
      || buildDialogueText(messages, { budget })
    // A reminder is appended to the prompt slot, never to `dialogue`: the
    // current turn must stay the model's own words, or the gateway's intent
    // router starts reading the plugin's instructions as a user request.
    const promptText = buildPromptText({ systemText, toolManual, historyText, reminderText })

    // Attach only on the user's own turn. On continuation steps the image is
    // already part of the upstream conversation; re-attaching it would route
    // the whole step to the gateway's visual pipeline (Volcano) and drop the
    // selected model's reasoning and web search.
    const attachment = !continuation && resolveAttachment
      ? await resolveAttachment({ authorization, options, signal: options.signal })
      : null

    let response
    try {
      const userId = await ensureUserId({ authorization, signal: options.signal })
      // Chat has no model field. Hold the account until fetch resolves with
      // the headers, but let the SSE bodies stream concurrently.
      response = await runAccountExclusive(authorization, async () => {
        if (options.signal?.aborted) throw failure('请求已取消', 'ABORTED')
        await ensureActiveModel({ authorization, modelCode, thinking, webSearch, signal: options.signal })
        const opened = await postChat({
          authorization,
          userId,
          sessionId: upstreamSessionId,
          dialogue: dialogueText,
          prompt: promptText,
          thinking,
          webSearch: !!webSearch,
          attachment,
          signal: options.signal,
        })
        return opened.response
      })
    } catch (error) {
      const normalized = normalizeUpstreamError(error)
      // A gateway hiccup must not cost the user their question; retry briefly.
      if (normalized.code === 'TRANSPORT' && attempt < 2 && !options.signal?.aborted) {
        await sleep(800 * (attempt + 1))
        continue
      }
      throw normalized
    }

    const contentType = response.headers.get('content-type') ?? ''
    if (!response.ok || contentType.includes('application/json')) {
      let payload = null
      const raw = await response.text().catch(() => '')
      try {
        payload = JSON.parse(raw)
      } catch {
        payload = null
      }
      throw normalizeUpstreamError(new UpstreamError(
        payload?.message || payload?.msg || raw.slice(0, 200) || `HTTP ${response.status}`,
        { status: response.status, code: String(payload?.code ?? ''), body: raw.slice(0, 2000) },
      ))
    }
    if (!response.body) throw failure('上游没有返回流（body 为空）', 'TRANSPORT', 502)

    const stream = new TurnStream()
    const holdsToolOutput = tools.length > 0
    const splitter = createMarkerSplitter({ enabled: holdsToolOutput })
    let held = ''
    let emitted = false
    let ideaCard = false
    let nonAnswerCommand = ''
    let streamError = ''
    let streamCode = ''

    let yieldedAny = false
    for await (const payload of readSse(response.body)) {
      const frame = parseFrame(payload)
      if (!frame || frame.skip) continue
      if (frame.error && !streamError) {
        streamError = frame.error
        streamCode = frame.code || ''
      }
      if (frame.model) stream.model = frame.model
      // Continue the same cloud conversation on every later step of this DSH
      // session; the first frame of a turn carries the id the gateway minted.
      if (frame.sessionId) {
        upstreamSessionId = String(frame.sessionId)
        rememberUpstreamSession(sessionKey, upstreamSessionId)
      }
      if (frame.ideaCard) ideaCard = true
      if (frame.outputCommand && frame.outputCommand !== '000') nonAnswerCommand = frame.outputCommand
      if (frame.reasoning && !streamError) stream.pushReasoning(frame.reasoning)
      if (frame.text) {
        const delta = splitter.push(splitter.text + frame.text)
        if (delta) {
          if (!holdsToolOutput) {
            emitted = true
            stream.pushText(delta)
          } else {
            // Marker holding is on, so release bounded slices rather than
            // buffering a whole answer: the user sees progress even when a
            // call is coming.
            held += delta
            while (held.length >= HELD_OUTPUT_LIMIT) {
              stream.pushText(held.slice(0, HELD_OUTPUT_LIMIT))
              held = held.slice(HELD_OUTPUT_LIMIT)
              emitted = true
            }
          }
        }
      }
      // Publish what this read produced while the socket stays open.
      for (const chunk of stream.drain()) {
        yieldedAny = true
        yield chunk
      }
    }

    // A frame error can arrive after prose; it still fails the turn, because a
    // half answer presented as a whole one is worse than an error.
    if (streamError) {
      if (streamCode === OVER_LIMIT_CODE && !emitted && !yieldedAny && attempt === 0 && budget > 4000) {
        budget = Math.max(2000, Math.floor(budget / 2))
        continue
      }
      const err = normalizeUpstreamError(new UpstreamError(streamError, { code: streamCode, status: 502 }))
      err.emitted = emitted || yieldedAny
      throw err
    }

    const tail = splitter.flush()
    if (tail && holdsToolOutput) held += tail
    const { calls, text, rejected } = extractToolCalls(splitter.text, tools)

    if (rejected.length && !reminderUsed) {
      reminderUsed = true
      reminderText = `上一轮工具调用被拒绝：${rejected.join('；')}。请修正参数后只输出一次合法的 <tool_call> 标记。`
      continue
    }

    // A tool-shaped answer that produced no call means the marker was mangled.
    // One reminder fixes it in practice; more would loop.
    const needsReminder = !reminderUsed
      && holdsToolOutput
      && calls.length === 0
      && rejected.length === 0
      && !emitted
      && !ideaCard
      && !nonAnswerCommand
      && !stream.reasoning.trim()
      && (!held.trim() || looksLikeBrokenMarkup(held) || !text.trim())
    if (needsReminder) {
      reminderUsed = true
      continue
    }

    const empty = !emitted && !text.trim() && calls.length === 0 && !stream.reasoning.trim()
    if (empty && emptyRetries < MAX_EMPTY_RETRIES) {
      emptyRetries += 1
      await sleep(EMPTY_RETRY_DELAYS_MS[emptyRetries - 1] ?? 1500)
      continue
    }

    // Any prose still held back was ordinary text after all: release it and
    // close the open text block.
    if (held) {
      stream.pushText(held)
      held = ''
    }
    stream.closeTextual()
    for (const chunk of stream.drain()) yield chunk

    if (calls.length) {
      for (const call of calls) {
        const index = stream.index + 1
        stream.index = index
        yield { type: 'block-start', index, blockType: 'tool-call' }
        const id = ToolCallId(call.id)
        yield { type: 'tool-call-delta', index, id, name: call.name, argumentsDelta: call.arguments }
        yield { type: 'block-end', index, block: { type: 'tool-call', id, name: call.name, arguments: call.arguments } }
      }
    }

    const promptTokens = estimateTokens(promptText) + estimateTokens(dialogueText)
    const completionTokens = estimateTokens(stream.text) + estimateTokens(stream.reasoning)
    yield {
      type: 'usage',
      usage: { inputTokens: promptTokens, outputTokens: completionTokens, totalTokens: promptTokens + completionTokens },
    }

    if (!stream.text.trim() && !calls.length && !stream.reasoning.trim()) {
      const reason = ideaCard
        ? '上游返回的是功能推荐卡片，没有回答正文。换一种说法再问，或换一个模型。'
        : nonAnswerCommand
          ? `上游返回非回答指令（${nonAnswerCommand}），没有正文。`
          : '模型返回了空回答（已经重试两次）。'
      yield { type: 'finish', reason: { kind: 'error', failure: { message: reason, code: 'EMPTY_RESPONSE' } } }
      return
    }

    if (stream.model && stream.model === modelCode) {
      observeActiveModel({ authorization, modelCode: stream.model })
    }

    yield { type: 'finish', reason: { kind: calls.length ? 'tool-calls' : 'stop' } }
    return
  }
}

/**
 * The context window to advertise for one model.
 *
 * This number is **not** derived from the gateway's `maxInputLength`, and the
 * mistake of deriving it that way is worth recording.
 *
 * `maxInputLength` limits the characters of the *current turn* only — the
 * `dialogue` slot. History travels in `prompt`, which the gateway does not
 * length-check at all. So it says nothing about how much conversation this route
 * can carry, and using it as a context window produced a number that was too
 * small for a conversation that already existed: compaction then had no range to
 * reduce and every model switch was refused.
 *
 * What the window is actually for is telling DSH how much history to keep before
 * compacting. The gateway accepts a very large prompt (hundreds of thousands of
 * characters are answered normally), so a generous window is both honest and
 * useful: it keeps long conversations intact instead of compacting them early.
 *
 * The value is therefore a fixed capacity for the route, and every model gets
 * it. A per-model number here would only repeat the mistake above — the account
 * reports no usable token window, so there is nothing to differentiate them by.
 */
const CONTEXT_WINDOW_TOKENS = 256_000

/**
 * A per-model hint is kept only to pick between "the route can obviously hold
 * more" and the default; it never lowers the advertised capacity.
 *
 * @param entry the catalogue row for one model, if the account reported one.
 * @returns the context window to publish.
 */
export function contextWindowOf(entry) {
  const characters = Number(entry?.context) || 0
  // A turn ceiling above ~380k characters means the route is serving a very
  // large model, so the window is raised rather than capped — the gateway's own
  // prompt limit is far above this.
  if (characters > 380_000) return Math.min(1_000_000, Math.floor(characters / 1.5))
  return CONTEXT_WINDOW_TOKENS
}

/**
 * Whether a model may be offered the reasoning control.
 *
 * The account reports `enableSetThinking` per model, and that bit is the whole
 * answer: a model without it receives `enableModelThinking: false` on every
 * request, which the gateway's own protocol notes confirm. Offering the control
 * there would be a switch that changes nothing — worse than no control, because
 * it claims a capability the model does not have.
 *
 * The test is positive (`=== true`), not permissive, and that direction is
 * deliberate. A permissive test treats an *absent* field as support, so a change
 * in the account payload would silently attach the control to every model,
 * including ones that cannot think. The positive test fails the other way: a
 * changed payload hides the control everywhere, which is visibly wrong and
 * therefore fixable. Only one of those two failures is safe.
 *
 * A model absent from the catalogue entirely is treated as incapable for the
 * same reason: nothing vouches for it.
 *
 * @param entry the catalogue row for one model, if the account reported one.
 * @returns whether the reasoning control should be published.
 */
export function thinkingCapable(entry) {
  return entry?.thinking === true
}

/**
 * The model name shown in the picker, marked with its thinking capability.
 *
 * The bit is not guessable from the name: `huoshan_deepseek_v4_1_flash` cannot
 * think while `blian_deepseek_v4_flash` can, so a user looking at two DeepSeek
 * entries had no way to know why only one of them offered the effort control.
 * Spelling it out in the name answers that where the question is asked — in the
 * picker — instead of requiring the account payload to be inspected.
 *
 * The marker is derived from {@link thinkingCapable}, the same predicate that
 * decides whether the control is published, so the label and the control can
 * never disagree.
 *
 * @param entry the catalogue row for one model, if the account reported one.
 * @param fallbackName the name to use when the catalogue has none.
 * @returns the display name with its capability marker.
 */
export function labelledModelName(entry, fallbackName) {
  const base = String(entry?.name || fallbackName || '').trim()
  if (!base) return base
  // Idempotent: a name that already carries a marker is not marked twice, so a
  // cached or re-derived entry cannot accumulate suffixes.
  if (/[（(]可思考[）)]$/.test(base) || /[（(]无思考[）)]$/.test(base)) return base
  return thinkingCapable(entry) ? `${base}（可思考）` : `${base}（无思考）`
}

/**
 * The provider route id this adapter owns.
 */
export const PROVIDER_ID = 'mcloud'

/**
 * The adapter. It owns one provider route and answers with the catalog this
 * account reports, so the model picker offers only switchable models.
 */
export class MCloudAdapter extends LlmAdapter {
  constructor({ displayName, readCredential, readCandidates, autoFailover, webSearchEnabled, onAccountFailure, attachments, enabledModels, visionOf }) {
    super()
    this.displayName = displayName
    this.readCredential = readCredential
    // 可选多账号候选列表读取器：返回按优先级排列的可用账号 [{ id, label, authorization }]。
    this.readCandidates = readCandidates
    this.autoFailover = autoFailover
    this.webSearchEnabled = webSearchEnabled
    this.onAccountFailure = onAccountFailure
    this.attachments = attachments
    // 模型选择器白名单：返回 string[]，空数组表示全部。
    this.enabledModels = enabledModels
    // 模态判定（代号/名称 → 是否视觉），由 Host 注入以共享同一套规则。
    this.visionOf = visionOf
  }

  async _resolveCandidates(preferredAccountId = '') {
    if (typeof this.readCandidates === 'function') {
      const list = await this.readCandidates({ preferredAccountId }) || []
      if (list.length > 0) return list
    }
    const primary = await this.readCredential()
    return [primary]
  }

  providerInfo(provider) {
    return { id: provider, name: this.displayName }
  }

  /**
   * Advertise the models this account can switch to.
   *
   * Never throws. A model picker that cannot list anything looks broken, and
   * the reason it could not list is a login problem the settings page already
   * shows; the static catalogue is the honest fallback, because those are the
   * model ids the account whitelist is expected to serve.
   */
  async listModels(provider) {
    let models = []
    try {
      const candidates = await this._resolveCandidates()
      for (const candidate of candidates) {
        try {
          models = await accountModels({ authorization: candidate.authorization })
          if (models.length) break
        } catch { /* try next candidate */ }
      }
    } catch {
      models = fallbackModels()
    }
    if (!models.length) models = fallbackModels()
    const selectable = models.filter((model) => model.kind !== 'image' && model.kind !== 'video')
    // enabledModels 白名单：空=全部；全被滤光时回退全量，避免误配置把选择器清空。
    const allowed = new Set(this.enabledModels?.() ?? [])
    const kept = allowed.size === 0 ? selectable : selectable.filter((model) => allowed.has(model.code))
    const finalList = kept.length ? kept : selectable
    return finalList
      .map((model) => ({
        provider,
        id: model.code,
        name: labelledModelName(model, model.code),
        // Only models the upstream catalogue marks as native-multimodal declare
        // image input (review: don't widen this past the account metadata).
        inputModalities: (model.vision || this.visionOf?.(model.code, model.name)) ? ['text', 'image'] : ['text'],
      }))
  }

  async resolveModel(provider, model) {
    let entry
    try {
      const candidates = await this._resolveCandidates()
      for (const candidate of candidates) {
        try {
          const models = await accountModels({ authorization: candidate.authorization })
          entry = models.find((candidateModel) => candidateModel.code === model)
          if (entry) break
        } catch { /* try next candidate */ }
      }
      if (!entry) entry = fallbackModels().find((candidateModel) => candidateModel.code === model)
    } catch {
      entry = fallbackModels().find((candidateModel) => candidateModel.code === model)
    }
    const supportsThinking = thinkingCapable(entry)
    return {
      provider,
      id: model,
      name: labelledModelName(entry, model),
      inputModalities: (entry?.vision || this.visionOf?.(model, entry?.name)) ? ['text', 'image'] : ['text'],
      context: { contextWindow: contextWindowOf(entry) },
      ...supportsThinking ? { reasoning: REASONING_LEVELS } : {},
    }
  }

  async *stream(options) {
    const turnContent = currentTurnContent(options.messages)
    const cloudRefs = extractCloudFileRefs(turnContent)
    const preferredAccountId = cloudRefs.find((ref) => ref.accountId)?.accountId || ''
    const allCandidates = await this._resolveCandidates(preferredAccountId)
    const failoverOn = typeof this.autoFailover === 'function' ? this.autoFailover() !== false : true
    const candidates = failoverOn ? allCandidates : allCandidates.slice(0, 1)
    const webSearch = typeof this.webSearchEnabled === 'function' ? this.webSearchEnabled() !== false : true

    let lastError = null
    for (let index = 0; index < candidates.length; index += 1) {
      const candidate = candidates[index]
      const authorization = candidate.authorization
      const hasNext = index + 1 < candidates.length
      const modelCode = await resolveModelCode({ authorization, model: options.model, signal: options.signal })
        .catch(() => '')
      if (!modelCode) {
        const err = new LlmError(
          `「${options.model}」不在这个账号的可用模型里；可用模型：${(await accountModels({ authorization }).catch(() => []))
            .filter((model) => model.kind === 'chat').map((model) => model.code).join('、') || '未知'}`,
          'MODEL_UNSUPPORTED',
        )
        lastError = err
        if (hasNext && failoverOn) {
          try { this.onAccountFailure?.(candidate, err) } catch { /* ignore */ }
          continue
        }
        throw err
      }
      const models = await accountModels({ authorization }).catch(() => [])
      const modelInfo = models.find((entry) => entry.code === modelCode) ?? {}
      // Thinking is two facts ANDed together. The model must have the capability
      // bit, and the user must not have chosen `off`. An absent choice keeps the
      // old behaviour (thinking on) rather than silently turning it off, because
      // a caller that never touches the control still expects what it got before.
      const capable = thinkingCapable(modelInfo)
      const thinking = capable && options.reasoningEffort !== 'off'
      const shouldResolveAttachment = Boolean(this.attachments) || cloudRefs.length > 0

      try {
        yield* runTurn({
          authorization,
          options,
          localSessionId: options.sessionId,
          modelCode,
          thinking,
          webSearch,
          modelInfo,
          resolveAttachment: shouldResolveAttachment
            ? ({ authorization: auth, options: turnOptions, signal }) =>
              collectAttachment({
                authorization: auth,
                content: currentTurnContent(turnOptions.messages),
                signal,
                readImage: this.attachments
                  ? (ref, readSignal) => this.attachments.readImageRequest(ref, imageTarget(ref), readSignal)
                  : undefined,
                fileHostPath: this.attachments
                  ? (ref) => this.attachments.fileHostPath?.(ref)
                  : undefined,
              })
            : undefined,
        })
        return
      } catch (error) {
        const normalized = normalizeUpstreamError(error)
        lastError = normalized
        if (hasNext && failoverOn && !error?.emitted && isFailoverError(normalized)) {
          try { this.onAccountFailure?.(candidate, normalized) } catch { /* ignore */ }
          continue
        }
        throw normalized
      }
    }
    if (lastError) throw lastError
  }
}

/**
 * The request-image target this route asks the attachment seam for.
 *
 * DSH 0.2.x uses `maxImageBytes` (hard byte limit) plus `imageTargetBytes`
 * (preferred size); older hosts used `maxBytes`. Send all of them so either
 * host resolves the target instead of seeing an undefined byte budget.
 */
function imageTarget(ref) {
  const bytes = Number(ref?.bytes) || 0
  const maxImageBytes = Math.max(bytes, 1024 * 1024)
  return {
    width: Number(ref?.width) || 0,
    height: Number(ref?.height) || 0,
    maxImageBytes,
    imageTargetBytes: bytes > 0 ? Math.min(bytes, maxImageBytes) : maxImageBytes,
    // Legacy field for older Host versions.
    maxBytes: maxImageBytes,
  }
}

/** The blocks of the current turn, which are the only ones carrying attachments. */
function currentTurnContent(messages) {
  const list = Array.isArray(messages) ? messages : []
  // DSH 0.3 appends `<system-reminder>` as user-role messages; start from the
  // real user turn so the image/file blocks travelling beside it are picked up.
  const start = currentTurnStartIndex(list)
  const slice = start < 0 ? list : list.slice(start)
  const content = []
  for (const message of slice) {
    if (message?.role !== 'user') continue
    for (const block of Array.isArray(message.content) ? message.content : []) content.push(block)
  }
  // Attachments are per-request. Never re-attach an image from an earlier
  // turn: the gateway routes any request carrying an image to its Volcano
  // vision pipeline, which then answers the whole turn from the picture and
  // loses the selected model's reasoning and web search. History keeps a
  // `[图片]` placeholder instead, and the earlier answer stays as context.
  return content
}
