// Data adapters for the context panel. Pure logic plus thin reads of the
// engine services — no view code, no timers, so every branch is unit-testable
// with a plain fake ctx.
//
// Sources, in the order the panel prefers them:
//   1. `sessionProjections.snapshot(session, ['contextPressure', 'contextBreakdown'])`
//      — the engine's own projection of the prompt the next turn would send.
//   2. `tokenMeter.contextPressure(session)` — the same pressure, no breakdown.
//   3. nothing: index.js falls back to the last assistant/message usage and
//      says so in the footnote.

import { remember, tail } from './config.js'

/** Positive finite number, else 0. */
const count = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)
const known = (v) => Number.isSafeInteger(v) && v >= 0 ? v : null
// Only draw complete input/output samples. A normalized legacy zero does not
// establish field presence; explicit reported zero does.
function usageCounts(raw) {
  const evidence = raw?.reported ?? raw
  const input = known(evidence?.inputTokens ?? evidence?.uncachedInputTokens)
  const output = known(evidence?.outputTokens)
  if (input === null || output === null || (!raw?.reported && (input === 0 || output === 0))) return null
  const cacheRead = evidence?.cacheReadTokens == null ? 0 : known(evidence.cacheReadTokens)
  const cacheWrite = evidence?.cacheWriteTokens == null ? 0 : known(evidence.cacheWriteTokens)
  if (cacheRead === null || cacheWrite === null || !Number.isSafeInteger(input + cacheRead + cacheWrite)) return null
  return { input: input + cacheRead + cacheWrite, output, cacheRead }
}


/** A service by name, or undefined when the host has not loaded it. */
function service(ctx, name) {
  try {
    return ctx?.get?.(name) ?? undefined
  } catch {
    return undefined
  }
}

/**
 * One projection out of a snapshot. The projection store answers either a
 * `key -> value` map or a list of entries carrying their own key.
 */
function pick(snapshot, key) {
  if (snapshot === null || typeof snapshot !== 'object') return undefined
  const direct = snapshot[key]
  if (direct !== undefined) return direct
  const list = Array.isArray(snapshot) ? snapshot : snapshot.projections
  if (!Array.isArray(list)) return undefined
  for (const entry of list) {
    if (entry !== null && typeof entry === 'object' && (entry.key === key || entry.id === key)) {
      return entry.value ?? entry.data ?? entry
    }
  }
  return undefined
}

/** The session object behind a scope, when the host has it loaded. */
export function sessionOf(ctx, sessionId) {
  if (typeof sessionId !== 'string') return undefined
  const sessions = service(ctx, 'sessions')
  try {
    return sessions?.get?.(sessionId) ?? undefined
  } catch {
    return undefined
  }
}

/**
 * The context pressure of one session.
 * @returns {{ pressureTokens: number, projectedTokens: number | null, contextWindow: number | null,
 *   system: number | null, tools: number | null, message: number | null, estimated: boolean } | null}
 */
export function readPressure(ctx, session) {
  if (session === undefined || session === null) return null
  const projections = service(ctx, 'sessionProjections')
  if (typeof projections?.snapshot === 'function') {
    let snapshot
    try {
      // The projections may be keyed by session; fall back to the id form.
      snapshot = projections.snapshot(session, ['contextPressure', 'contextBreakdown'])
      if (snapshot === undefined || snapshot === null) {
        snapshot = projections.snapshot(session?.id ?? session, ['contextPressure', 'contextBreakdown'])
      }
    } catch {
      snapshot = undefined
    }
    const pressure = pick(snapshot, 'contextPressure')
    if (pressure !== null && typeof pressure === 'object' && Number.isFinite(pressure.pressureTokens) && pressure.pressureTokens >= 0) {
      const breakdown = pick(snapshot, 'contextBreakdown')
      const window = count(pressure.contextWindow)
      return {
        pressureTokens: count(pressure.pressureTokens),
        projectedTokens: Number.isFinite(pressure.projectedTokens) ? pressure.projectedTokens : null,
        contextWindow: window > 0 ? window : null,
        system: breakdown === null || typeof breakdown !== 'object' ? null : known(breakdown.systemTokens),
        tools: breakdown === null || typeof breakdown !== 'object' ? null : known(breakdown.toolsTokens),
        message: breakdown === null || typeof breakdown !== 'object' ? null : known(breakdown.messageTokens),
        estimated: false,
      }
    }
  }

  const meter = service(ctx, 'tokenMeter')
  if (typeof meter?.contextPressure === 'function') {
    let pressure
    try {
      pressure = meter.contextPressure(session)
    } catch {
      pressure = undefined
    }
    if (pressure !== null && typeof pressure === 'object' && Number.isFinite(pressure.pressureTokens) && pressure.pressureTokens >= 0) {
      const window = count(pressure.contextWindow)
      return {
        pressureTokens: count(pressure.pressureTokens),
        projectedTokens: null,
        contextWindow: window > 0 ? window : null,
        system: null,
        tools: null,
        message: null,
        estimated: true, source: 'meter',
      }
    }
  }

  return null
}

/** The context window of the model this session would call, or null. */
export function readWindow(ctx, sessionId) {
  const session = sessionOf(ctx, sessionId)
  let request
  try {
    request = typeof session?.requestContext === 'function' ? session.requestContext() : undefined
  } catch {
    request = undefined
  }
  const window = count(request?.contextWindow)
  return window > 0 ? window : null
}

/** The first non-empty string among the candidates, or null. */
export function firstText(...candidates) {
  for (const value of candidates) {
    if (typeof value === 'string' && value.trim() !== '') return value
  }
  return null
}

/**
 * What this session would send, and under which model: the name, the context
 * window and the request/output ceiling with an explicit kind. Numeric values are null when the engine does
 * not expose it, so the panel shows an em dash instead of a guess.
 * @returns {{ name: string | null, window: number | null, requestLimit: number | null, requestLimitKind: "output" | "request", provider: string | null }}
 */
export function requestInfo(session) {
  let request
  try {
    request = typeof session?.requestContext === 'function' ? session.requestContext() : undefined
  } catch {
    request = undefined
  }
  const model = request?.model
  const name = firstText(
    typeof model === 'object' && model !== null ? model.id : undefined,
    typeof model === 'object' && model !== null ? model.name : undefined,
    typeof model === 'string' ? model : undefined,
    request?.modelName,
    request?.modelId,
    session?.header?.model,
  )
  const window = count(request?.contextWindow)
  const outputLimit = count(request?.maxOutputTokens) || count(request?.maxTokens)
  const limit = outputLimit || count(request?.requestTokenLimit)
  return {
    name,
    window: window > 0 ? window : null,
    requestLimit: limit > 0 ? limit : null,
    requestLimitKind: outputLimit > 0 ? 'output' : 'request',
    provider: firstText(request?.provider, request?.providerId),
  }
}

/**
 * The last `n` model calls of a session, oldest first: the prompt the call
 * sent and what it answered with.
 * @returns {Array<{ turn: number | null, input: number, output: number, cacheRead: number }>}
 */
export function recentTurns(session, n = 12) {
  return tail(usagePoints(session).filter(point => point.committed), n)

}

/** How many compaction events the panel remembers. */
export const COMPACTION_HISTORY = 12

/** What a compaction looks like from the outside. */
export const emptyCompaction = () => ({ active: false, turn: null, tokens: 0, at: null, count: 0, error: null, history: [] })

/**
 * Follow `compaction/*` on the session event bus. `onState` runs after every
 * change; the returned handle keeps the current state and the unsubscribe.
 */
export function trackCompaction(ctx, onState, maxSessions = 128) {
  const states = new Map()
  let latestId
  let state = emptyCompaction()
  const notify = () => {
    states.set(latestId, state)
    if (typeof onState === 'function') onState(state, latestId)
  }
  const off = ctx.on('session/event', (session, event) => {
    const type = event?.type
    const id = typeof session === 'string' ? session : session?.id ?? session?.header?.id
    if (!id || !type?.startsWith('compaction/')) return
    latestId = id
    state = remember(states, id, emptyCompaction, maxSessions)
    if (type === 'compaction/start') {
      state = { ...state, active: true, turn: Number.isInteger(event.data?.turn) ? event.data.turn : state.turn, error: null }
      return notify()
    }
    if (type === 'compaction/end') {
      const error = event.data?.error
      state = {
        ...state,
        active: false,
        turn: Number.isInteger(event.data?.turn) ? event.data.turn : state.turn,
        error: error === undefined || error === null ? null : String(error),
      }
      return notify()
    }
    if (type === 'compaction/prune' || type === 'compaction/summary') {
      const at = typeof event.time === 'number' ? event.time : Date.now()
      const release = {
        kind: type === 'compaction/prune' ? 'prune' : 'summary',
        turn: Number.isInteger(event.data?.turn) ? event.data.turn : state.turn,
        tokens: count(event.data?.shadowedTokenCount),
        at,
      }
      state = {
        ...state,
        tokens: release.tokens,
        at,
        count: state.count + 1,
        history: [release, ...state.history].slice(0, COMPACTION_HISTORY),
      }
      return notify()
    }
    return undefined
  })
  return {
    current: (id) => states.get(id) ?? emptyCompaction(),
    dispose: () => {
      states.clear()
      if (typeof off === 'function') off()
    },
  }
}

/** Pressure as a share of the window, 0–1; null when either side is unknown. */
export function ratio(pressureTokens, contextWindow) {
  if (!Number.isFinite(pressureTokens) || pressureTokens < 0) return null
  if (!Number.isFinite(contextWindow) || contextWindow <= 0) return null
  return pressureTokens / contextWindow
}

/** ok < 0.6 ≤ warn ≤ 0.85 < danger; unknown without a ratio. */
export function level(r) {
  if (r === null || !Number.isFinite(r)) return 'unknown'
  if (r < 0.6) return 'ok'
  if (r <= 0.85) return 'warn'
  return 'danger'
}

/** The view's tone vocabulary for a level. */
export const toneOf = (l) => ({ ok: 'good', warn: 'warn', danger: 'bad' })[l] ?? 'muted'

/** 980 · 12.4k · 186k · 1.25M */
export function compact(n) {
  if (!Number.isFinite(n) || n < 0) return '—'
  if (n < 1000) return String(Math.round(n))
  if (n < 1e5) return `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}k`
  if (n < 1e6) return `${Math.round(n / 1e3)}k`
  return `${(n / 1e6).toFixed(2).replace(/\.?0+$/, '')}M`
}

/** 0.634 → "63%"; null → "—". */
export const percent = (r) => (r === null || !Number.isFinite(r) ? '—' : `${Math.round(r * 100)}%`)

/* ────────────────────────── session-wide views ────────────────────────── */

/** Every event a session has, or an empty list when the host cannot answer. */
export function eventsOf(session, limit = Infinity) {
  if (limit <= 0) return []
  let events
  try {
    events = typeof session?.snapshotEvents === 'function' ? session.snapshotEvents() : undefined
  } catch {
    events = undefined
  }
  return Array.isArray(events) ? (Number.isFinite(limit) ? events.slice(-limit) : events).filter((e) => e !== null && typeof e === 'object') : []
}

/** `arguments` of a tool-call block, as an object; a JSON string is parsed. */
function callArgs(block) {
  const raw = block?.arguments ?? block?.args ?? block?.input
  if (raw !== null && typeof raw === 'object') return raw
  if (typeof raw === 'string' && raw.trim() !== '') {
    try {
      const parsed = JSON.parse(raw)
      return parsed !== null && typeof parsed === 'object' ? parsed : {}
    } catch {
      return {}
    }
  }
  return {}
}

/** Every `{type:'tool-call'}` block in one event, whatever nesting it uses. */
export function toolCallBlocks(event) {
  const data = event?.data ?? {}
  const blocks = []
  const seen = new Set()
  // Host events: a `tool/call` carries one call directly on `data`.
  if (event?.type === 'tool/call' && typeof data.name === 'string') {
    blocks.push({ id: data.callId, name: data.name, arguments: data.arguments, turn: data.turn, step: data.step })
    if (data.callId !== undefined) seen.add(data.callId)
  }
  const lists = [data.content, data.blocks, data.message?.content, data.message?.blocks]
  for (const list of lists) {
    if (!Array.isArray(list)) continue
    for (const block of list) {
      if (block !== null && typeof block === 'object' && block.type === 'tool-call' && typeof block.name === 'string') {
        const key = block.id ?? block.toolCallId ?? block
        if (seen.has(key)) continue
        seen.add(key)
        blocks.push(block)
      }
    }
  }
  return blocks
}

/** The tool name looks like a shell: its call runs a command. */
function isCommandName(name) {
  return typeof name === 'string' && /^(ops_bash|bash|shell|exec|run_command|terminal|cmd)/i.test(name)
}

/** A path-ish argument, or null. */
function pathOf(args) {
  for (const key of ['path', 'file_path', 'filePath', 'file', 'notebook_path', 'target']) {
    const value = args?.[key]
    if (typeof value === 'string' && value.trim() !== '') return value.trim()
  }
  return null
}

/** Newest-first list of `{ name, count, last }` for every tool the session called. */
export function toolCalls(session) {
  const calls = new Map()
  for (const event of eventsOf(session)) {
    for (const block of toolCallBlocks(event)) {
      const seen = calls.get(block.name) ?? { name: block.name, count: 0, last: 0 }
      seen.count += 1
      seen.last = Math.max(seen.last, Number.isFinite(event.time) ? event.time : 0)
      calls.set(block.name, seen)
    }
  }
  return [...calls.values()]
}

/** `{ path, count, lines, last }` per file touched by a tool call. */
export function fileActivity(session) {
  const files = new Map()
  for (const event of eventsOf(session)) {
    for (const block of toolCallBlocks(event)) {
      const args = callArgs(block)
      const path = pathOf(args)
      if (path === null) continue
      const entry = files.get(path) ?? { path, count: 0, lines: 0, last: 0 }
      entry.count += 1
      entry.lines += lineCount(args, block)
      entry.last = Math.max(entry.last, Number.isFinite(event.time) ? event.time : 0)
      files.set(path, entry)
    }
  }
  return [...files.values()]
}

/** Lines a call claims to touch: an explicit count, else the content it wrote. */
function lineCount(args, block) {
  for (const key of ['line_count', 'linesTouched', 'lines']) {
    if (Number.isFinite(args?.[key])) return count(args[key])
  }
  const body = args?.content ?? args?.new_string ?? args?.text ?? block?.result
  return typeof body === 'string' ? body.split('\n').length : 0
}

/**
 * Commands the session ran, newest first: `{ cmd, name, turn, step, ms, exit, failed }`.
 * Pairs a `tool/call` with the `tool/result` that names it.
 */
export function commandActivity(session, limit = 20) {
  const events = eventsOf(session)
  const results = new Map()
  for (const event of events) {
    if (event?.type !== 'tool/result') continue
    const id = event.data?.message?.toolCallId
    if (typeof id === 'string') results.set(id, event)
  }
  const rows = []
  for (const event of events) {
    if (event?.type !== 'tool/call') continue
    const data = event.data ?? {}
    const name = typeof data.name === 'string' ? data.name : ''
    const args = callArgs(data)
    const cmd = [args.cmd, args.command, args.script].find((value) => typeof value === 'string' && value.trim() !== '') ?? null
    if (cmd === null && !isCommandName(name)) continue
    const result = results.get(data.callId)
    const exit = result?.data?.meta?.opsShell?.exitCode
    rows.push({
      cmd: cmd === null ? name : cmd.trim(),
      name,
      turn: Number.isInteger(data.turn) ? data.turn : null,
      step: Number.isInteger(data.step) ? data.step : null,
      ms: result !== undefined && Number.isFinite(result.time) && Number.isFinite(event.time) ? Math.max(0, result.time - event.time) : null,
      exit: Number.isFinite(exit) ? exit : null,
      failed: result?.data?.message?.isError === true || (Number.isFinite(exit) && exit !== 0),
    })
  }
  return rows.slice(-Math.max(1, limit)).reverse()
}

/** Timing summary: mean first-token latency, generation span, and time spent in tools. */
export function timingStats(session) {
  const events = eventsOf(session)
  const started = new Map()
  const calls = new Map()
  let ttft = 0
  let ttftCount = 0
  let gen = 0
  let genCount = 0
  let toolMs = 0
  let toolCount = 0
  for (const event of events) {
    const type = event?.type
    const data = event?.data ?? {}
    if (type === 'step/start' && Number.isFinite(event.time)) {
      started.set(`${data.turn}:${data.step}`, event.time)
    } else if (type === 'tool/call' && typeof data.callId === 'string') {
      calls.set(data.callId, event.time)
    } else if (type === 'tool/result') {
      const at = calls.get(data.message?.toolCallId)
      if (Number.isFinite(at) && Number.isFinite(event.time)) {
        toolMs += Math.max(0, event.time - at)
        toolCount += 1
      }
    } else if (type === 'assistant/message' && Array.isArray(data.stream)) {
      const times = data.stream.map((row) => (Number.isFinite(row?.time) ? row.time : null)).filter((time) => time !== null)
      if (times.length === 0) continue
      const first = Math.min(...times)
      const last = Math.max(...times)
      const stepStart = started.get(`${data.turn}:${data.step}`)
      if (Number.isFinite(stepStart) && first >= stepStart) {
        ttft += first - stepStart
        ttftCount += 1
      }
      if (last > first) {
        gen += last - first
        genCount += 1
      }
    }
  }
  return {
    ttftMs: ttftCount === 0 ? null : Math.round(ttft / ttftCount),
    genMs: genCount === 0 ? null : Math.round(gen / genCount),
    toolMs: Math.round(toolMs),
    toolCalls: toolCount,
    steps: started.size,
  }
}

/** Counts the reference dashboard shows: turns, steps, requests, commands, compactions. */
export function sessionCounts(session) {
  const users = new Set()
  let turns = 0
  let steps = 0
  let requests = 0
  let commands = 0
  let compactions = 0
  let prunes = 0
  let shadowed = 0
  for (const event of eventsOf(session)) {
    const type = event?.type
    const data = event?.data ?? {}
    if (type === 'turn/start') turns += 1
    else if (type === 'step/start') steps += 1
    else if (type === 'assistant/message') requests += 1
    else if (type === 'tool/call' && isCommandName(data.name)) commands += 1
    else if (type === 'compaction/summary') {
      compactions += 1
      if (Number.isFinite(data.shadowedTokenCount)) shadowed += data.shadowedTokenCount
    } else if (type === 'compaction/prune') prunes += 1
    else if (type === 'user/message' && typeof data.id === 'string') users.add(data.id)
  }
  return { turns, steps, requests, commands, compactions, prunes, shadowedTokens: shadowed, userMessages: users.size }
}

/** The last `n` events as `{ type, seq, tokens, time }`, newest first. */
export function eventFeed(session, n = 20) {
  const usage = (event) => {
    const u = event.data?.usage ?? event.data?.chunk?.usage
    if (u === null || typeof u !== 'object') return 0
    return count(u.inputTokens) + count(u.cacheReadTokens) + count(u.cacheWriteTokens) + count(u.outputTokens)
  }
  return eventsOf(session)
    .map((event, index) => ({
      type: typeof event.type === 'string' ? event.type : '—',
      seq: Number.isInteger(event.seq) ? event.seq : index + 1,
      tokens: usage(event) || count(event.data?.shadowedTokenCount),
      time: Number.isFinite(event.time) ? event.time : null,
    }))
    .reverse()
    .slice(0, n)
}

/**
 * One usage sample per committed model call: `{ turn, step, input, output, cacheRead }`.
 * `assistant/chunk` carries per-step samples; `assistant/message` settles the call.
 */
export function usagePoints(session) {
  const events = eventsOf(session)
  const points = []
  // Chunks are provisional cumulative samples. Terminal events supersede them.
  const sampleKey = (data) => `${data?.turn}:${data?.step ?? 'unknown'}`
  const rawUsage = (data) => data?.usage ?? (Array.isArray(data?.stream) ? data.stream.findLast(row => row.type === 'chunk' && row.chunk?.type === 'usage')?.chunk.usage : undefined)
  const settled = new Set(events.filter(e => ['assistant/message', 'assistant/attempt'].includes(e.type) && Number.isInteger(e.data?.turn) && usageCounts(rawUsage(e.data)) !== null).map(e => sampleKey(e.data)))
  const provisional = new Map()
  const seen = new Set()
  for (const [index, event] of events.entries()) {
    const data = event.data ?? {}
    const terminal = event.type === 'assistant/message' || event.type === 'assistant/attempt'
    const chunk = event.type === 'assistant/chunk' && data.chunk?.type === 'usage'
    if (!terminal && !chunk) continue
    const stream = Array.isArray(data.stream) ? data.stream : []
    const usage = chunk ? data.chunk.usage : data.usage ?? stream.findLast((row) => row.type === 'chunk' && row.chunk?.type === 'usage')?.chunk.usage
    const counts = usageCounts(usage)
    if (counts === null) continue
    const turn = Number.isInteger(data.turn) ? data.turn : null
    const step = Number.isInteger(data.step) ? data.step : null
    if (chunk && turn !== null && settled.has(sampleKey(data))) continue
    const id = Number.isInteger(event.seq) ? `seq:${event.seq}` : `event:${index}`
    if (seen.has(id)) continue
    seen.add(id)
    const point = {
      turn, step, id, order: index, at: Number.isFinite(event.time) ? event.time : null,
      committed: event.type === 'assistant/message' && data.interrupted !== true,
      ...counts,
    }
    if (chunk) provisional.set(turn === null ? id : `${turn}:${step}`, point)
    else points.push(point)
  }
  return [...points, ...provisional.values()].sort((a, b) => a.order - b.order).map(({ order, ...point }) => point)
}

/** Group samples by `turn` or `step`, summing the two buckets. */
export function foldPoints(points, granularity = 'turn') {
  const key = granularity === 'step' ? 'step' : 'turn'
  const rows = []
  const index = new Map()
  for (const [i, point] of points.entries()) {
    const id = point[key]
    const label = granularity === 'step' ? `${point.turn ?? '—'}.${id ?? '—'}` : String(id ?? '—')
    const group = point.turn == null ? `unknown:${i}` : label
    const at = index.get(group)
    if (at === undefined) {
      index.set(group, rows.length)
      rows.push({ label, input: point.input, output: point.output, cacheRead: point.cacheRead })
    } else {
      rows[at].input += point.input
      rows[at].output += point.output
      rows[at].cacheRead += point.cacheRead
    }
  }
  return rows
}

/** `total` keeps the values, `delta` shows the step-to-step change (never negative). */
export function seriesOf(rows, mode = 'total') {
  if (mode !== 'delta') return rows.map((row) => row)
  return rows.map((row, i) => {
    const prev = i === 0 ? { input: 0, output: 0, cacheRead: 0 } : rows[i - 1]
    return {
      label: row.label,
      input: Math.max(row.input - prev.input, 0),
      output: Math.max(row.output - prev.output, 0),
      cacheRead: Math.max(row.cacheRead - prev.cacheRead, 0),
    }
  })
}

/** Live sessions as `{ id, short, tokens, fraction, current }`, current first. */
export function fleet(ctx, currentId) {
  const sessions = service(ctx, 'sessions')
  let list
  try {
    list = typeof sessions?.list === 'function' ? sessions.list() : (sessions?.sessions ?? sessions?.all?.())
  } catch {
    list = undefined
  }
  const items = Array.isArray(list) ? list : list !== null && typeof list === 'object' ? [...(list.values?.() ?? [])] : []
  const rows = []
  for (const item of items) {
    const id = firstText(typeof item === 'string' ? item : (item?.id ?? item?.sessionId))
    if (id === null) continue
    const pressure = readPressure(ctx, sessionOf(ctx, id) ?? item)
    const tokens = pressure === null ? null : pressure.pressureTokens
    const window = pressure === null ? null : pressure.contextWindow
    rows.push({ id, tokens, fraction: window === null ? null : ratio(tokens, window), current: id === currentId })
  }
  return rows.sort((a, b) => Number(b.current) - Number(a.current) || b.tokens - a.tokens)
}

