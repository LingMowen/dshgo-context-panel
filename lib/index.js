// Host orchestration. Collect once per read; state is scoped to one session.
import { commandActivity, eventFeed, fileActivity, fleet, foldPoints, readPressure, readWindow, recentTurns, requestInfo, seriesOf, sessionCounts, sessionOf, timingStats, toolCalls, trackCompaction, usagePoints } from './collect.js'
import { contextData, contextView, stripData, summaryText, words } from './view.js'
import { applyWebPanel, SWITCHES } from './web-panel.js'
import { normalizeConfig, remember, tail } from './config.js'
import { createArchive } from './archive.js'
import { registerPrompts } from './prompts.js'
import { createSessionEvents } from './session-events.js'

export const name = 'dshgo-context-panel'
const UI = Object.freeze({ granularity: 'turn', trendMode: 'total', toolSort: 'count', fileSort: 'count' })
const REFRESH_ON = new Set(['assistant/message', 'assistant/attempt', 'compaction/start', 'compaction/end', 'compaction/prune', 'compaction/summary'])

export function apply(ctx, options = {}) {
  const config = normalizeConfig(options)
  const listeners = new Set()
  const preferences = new Map()
  const changed = () => { for (const notify of listeners) notify() }
  const archive = createArchive(config)
  const eventSource = createSessionEvents(ctx, config)
  eventSource.onChange(changed)
  ctx.inject(['sessionPersistence'], (pctx) => {
    eventSource.attach(pctx.get('sessionPersistence') ?? pctx.sessionPersistence)
  })
  registerPrompts(ctx, config)
  archive.ready.then(changed)
  const compaction = trackCompaction(ctx, changed, config.maxSessions)
  ctx.on('session/event', (session, event) => {
    const id = typeof session === 'string' ? session : session?.id ?? session?.header?.id
    eventSource.push(id, event)
    if (event?.type === 'assistant/message' || event?.type === 'assistant/attempt') {
      // Only the model id leaves the process (hashed session, numeric usage) —
      // pricing therefore needs the model name attached at record time.
      const model = requestInfo(typeof session === 'object' ? session : undefined)?.name
      if (archive.record(id, event, model)) archive.flush().then(changed)
    }
    if (REFRESH_ON.has(event?.type)) changed()
  })
  ctx.effect(() => () => { eventSource.dispose(); compaction.dispose(); preferences.clear(); listeners.clear(); return archive.flush() })

  function snapshot(scope) {
    const sessionId = typeof scope?.sessionId === 'string' ? scope.sessionId : undefined
    const session = sessionOf(ctx, sessionId)
    const events = eventSource.eventsFor(session ?? sessionId, config.maxNodes)
    const bounded = { snapshotEvents: () => events }
    const turns = recentTurns(bounded, config.maxKeptTurns)
    const contextWindow = readWindow(ctx, sessionId)
    let pressure = readPressure(ctx, session)
    if (pressure === null && turns.length > 0) {
      const last = turns[turns.length - 1]
      pressure = { pressureTokens: last.input + last.output, projectedTokens: null, contextWindow, system: null, tools: null, message: null, estimated: true, source: 'last-call' }
    }
    // Web supplies its own choices. Native choices are bounded and session-keyed.
    const ui = { ...UI, ...(scope?.ui === undefined ? preferences.get(sessionId) ?? {} : scope.ui) }
    const points = tail(foldPoints(usagePoints(bounded), ui.granularity), ui.granularity === 'step' ? config.maxRequestSteps : config.maxKeptTurns)
    return { pressure, contextWindow, compaction: compaction.current(sessionId), turns, hasSession: sessionId !== undefined,
      model: requestInfo(session), ui, config, insights: archive.insights(),
      counts: sessionCounts(bounded), timing: timingStats(bounded), commands: commandActivity(bounded, config.maxEvents),
      series: { granularity: ui.granularity, mode: ui.trendMode, rows: seriesOf(points, ui.trendMode) },
      tools: toolCalls(bounded), files: fileActivity(bounded).slice(0, config.maxFileOps), events: eventFeed(bounded, config.maxEvents), fleet: fleet(ctx, sessionId).slice(0, 12) }
  }
  const watch = (push) => { push(); listeners.add(push); return () => listeners.delete(push) }
  const choose = (scope, key, value) => {
    if (SWITCHES[key]?.includes(value)) {
      const ui = remember(preferences, scope?.sessionId, () => ({ ...UI }), config.maxSessions)
      if (ui[key] !== value) { ui[key] = value; changed() }
    }
  }
  ctx.inject(['dshGo'], (sctx) => {
    sctx.dshGo.panel('context', {
      view: (scope, caps) => contextView(scope, caps),
      data: (scope, emit) => watch(() => emit(contextData(snapshot(scope)))),
      actions: {
        refresh: () => [{ type: 'refresh' }],
        'trend-granularity': (scope, event) => choose(scope, 'granularity', event?.value),
        'trend-mode': (scope, event) => choose(scope, 'trendMode', event?.value),
        'tool-sort': (scope, event) => choose(scope, 'toolSort', event?.value),
        'file-sort': (scope, event) => choose(scope, 'fileSort', event?.value),
        copy: (scope, event) => ({ copy: summaryText(contextData(snapshot(scope)), event?.locale), toast: event?.locale?.startsWith('en') ? 'Copied' : '已复制' }),
      },
    })
    sctx.dshGo.strip('context-strip', (scope, emit, caps) => watch(() => emit(stripData(contextData(snapshot(scope)), caps?.locale))))
  })
  applyWebPanel(ctx, { data: (scope) => contextData(snapshot(scope)), sessions: () => fleet(ctx).slice(0, 12).map(({ id, tokens, fraction }) => ({ id, tokens, fraction })) })
}
export { words }
