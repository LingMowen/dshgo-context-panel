import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createTestHost } from '../../DSH-Go/sdk/plugin-kit/lib/testing.js'
import { V1_COMPONENTS } from '../../DSH-Go/sdk/plugin-kit/lib/view.js'
import { COMPACTION_HISTORY, compact, level, percent, ratio, requestInfo } from '../lib/collect.js'
import { apply } from '../lib/index.js'
import { modelRates } from '../lib/pricing.js'
import { contextData, contextView, stripData, summaryText } from '../lib/view.js'

const dir = fileURLToPath(new URL('..', import.meta.url))

/** An assistant/message event as the engine appends it. */
const call = (turn, input, cached, output) => ({
  type: 'assistant/message',
  seq: turn,
  time: 1_700_000_000_000 + turn,
  data: { turn, step: 1, usage: { inputTokens: input, cacheReadTokens: cached, cacheWriteTokens: 0, outputTokens: output, reasoningTokens: 0 } },
})

function fakeSession(id, events, overrides = {}) {
  const { contextWindow = 1_000_000, ...rest } = overrides
  return {
    id,
    header: { id },
    snapshotEvents: () => events,
    requestContext: () => ({ contextWindow, model: { id: 'DSH-chat', name: 'DSH Chat' }, provider: 'deepseek', maxOutputTokens: 64_000, ...rest }),
  }
}

/** A sessionProjections stand-in: the engine's `snapshot(session, keys)` shape. */
const projections = (snapshot) => ({
  snapshot: () => snapshot,
  onChanged: () => () => {},
  onEventChanged: () => () => {},
})

const PRESSURE = {
  contextPressure: { pressureTokens: 632_000, projectedTokens: 632_000, contextWindow: 1_000_000 },
  contextBreakdown: { systemTokens: 12_000, toolsTokens: 38_000, messageTokens: 582_000 },
}

/** Twelve model calls, so the trend and the table have something to show. */
const twelveTurns = () => Array.from({ length: 12 }, (_, i) => call(i + 1, 20_000 + i * 4_000, i * 1_000, 1_500 + i * 120))

function host({ sessions = [], services = {} } = {}) {
  const h = createTestHost({ dir, services: { sessions: { get: (id) => sessions.find((s) => s.id === id) }, ...services } })
  apply(h.ctx)
  return h
}

/** A host with real numbers everywhere: projections, twelve turns, a model. */
function fullHost() {
  const s1 = fakeSession('s1', twelveTurns())
  return { s1, h: host({ sessions: [s1], services: { sessionProjections: projections(PRESSURE) } }) }
}

/** Every `{$: 'data.…'}` path a view mentions, in document order. */
function bindings(node, out = []) {
  if (node === null || typeof node !== 'object') return out
  if (typeof node.$ === 'string') {
    out.push(node.$)
    return out
  }
  for (const value of Array.isArray(node) ? node : Object.values(node)) bindings(value, out)
  return out
}

/** Walk `data.a.b[0]` in the payload; undefined when any hop is missing. */
function resolve(data, path) {
  let cursor = data
  for (const part of path.replace(/^data\./, '').split(/[.[\]]/).filter(Boolean)) {
    if (cursor === null || cursor === undefined) return undefined
    cursor = cursor[part]
  }
  return cursor
}

const topTypes = (view) => view.children.map((c) => c.type)

/**
 * The children of tab `i`. The App keeps the current tab in its own state
 * (`DshUiTabBar` in `DSH_ui_plugin_controls.dart`), so the payload carries all
 * seven pages at once and the tests can address them by index.
 */
const pages = (view) => {
  const main = view.children[0].items
  const groups = main[2].children[0].items
  return [...main.slice(0, 2), ...groups]
}
const page = (view, i) => {
  if (i < 2) return pages(view)[i].children
  const more = view.children[0].items[2].children[0]
  return more.items[i - 2].children
}
const tabLabels = (view) => pages(view).map((item) => item.label)

/** Every component `type` a view uses, nested containers included. */
function* walkTypes(node) {
  if (node === null || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const item of node) yield* walkTypes(item)
    return
  }
  if (typeof node.type === 'string') yield node.type
  for (const value of Object.values(node)) yield* walkTypes(value)
}

test('view: a v2 root with the seven tabs the panel promises', async () => {
  const { h } = fullHost()
  const { view, stats } = await h.view('context', { sessionId: 's1' })
  assert.equal(view.v, 2)
  assert.equal(view.type, 'stack')
  assert.equal(view.accent, 'app')
  assert.equal(typeof view.title, 'string')
  assert.deepEqual(topTypes(view), ['tabs', 'actions', 'text'])
  assert.deepEqual(tabLabels(view), ['概览', '趋势', '工具', '文件', '事件', '压缩', '编队'])
  assert.equal(view.children[0].items[2].children[0].type, 'accordion')
  // Every page has children in this one payload; none is fetched on switch.
  assert.deepEqual(pages(view).map((item) => item.children.length > 0), Array(7).fill(true))
  assert.ok(stats.nodes <= 120, `nodes ${stats.nodes} within the panel budget`)
  assert.ok(stats.depth <= 8, `depth ${stats.depth} within the panel budget`)
})

test('view: the main occupancy card and support metrics retain their live values', async () => {
  const { h } = fullHost()
  const { view } = await h.view('context', { sessionId: 's1' })
  const overview = page(view, 0)
  const usage = overview[0].children[0].children[0]
  assert.deepEqual(usage.value, { $: 'data.usage.percent' })
  assert.deepEqual(usage.caption, { $: 'data.usage.ratioText' })
  assert.deepEqual(usage.tone, { $: 'data.usage.tone' })
  assert.deepEqual(overview[1].children.map(node => node.value), [{ $: 'data.usage.remainingText' }, { $: 'data.turns.lastInputText' }])
  assert.deepEqual(overview[1].children[1].trend, { $: 'data.turns.inputValues' })
})

test('view: the occupancy bar binds the fraction and model caption', async () => {
  const { h } = fullHost()
  const { view } = await h.view('context', { sessionId: 's1' })
  const bar = page(view, 0)[0].children[1]
  assert.equal(bar.type, 'progress')
  assert.deepEqual(bar.value, { $: 'data.usage.fraction' })
  assert.equal(bar.max, 1)
  assert.deepEqual(bar.caption, { $: 'data.model.name' })
  assert.deepEqual(bar.tone, { $: 'data.usage.ringTone' })
})

test('view: the status word rides a text node, never badge/tag with a binding', async () => {
  const { h } = fullHost()
  for (const locale of ['zh-CN', 'en-US']) {
    const { view } = await h.view('context', { sessionId: 's1' }, { locale })
    // `badge.text` / `tag.text` only accept a literal string in the app's
    // validator, so a bound status word has to be a text node.
    const types = []
    const walk = (node) => {
      if (node === null || typeof node !== 'object') return
      if (typeof node.type === 'string') types.push(node.type)
      for (const value of Array.isArray(node) ? node : Object.values(node)) walk(value)
    }
    walk(view)
    assert.deepEqual(types.filter((t) => t === 'badge' || t === 'tag'), [])
    const status = page(view, 0)[0].children[0].children[1]
    assert.equal(status.type, 'text')
    assert.deepEqual(status.tone, { $: 'data.badge.tone' })
  }
})

test('view: the notice is one callout bound to the advice line', async () => {
  const { h } = fullHost()
  const { view } = await h.view('context', { sessionId: 's1' })
  const callout = page(view, 0)[2]
  assert.equal(callout.type, 'callout')
  assert.deepEqual(callout.text, { $: 'data.notice.zh' })
  assert.deepEqual(callout.tone, { $: 'data.notice.tone' })
})

test('view: breakdown is a donut plus four keyValue rows behind a collapsible', async () => {
  const { h } = fullHost()
  const { view } = await h.view('context', { sessionId: 's1' })
  const section = page(view, 0)[4]
  assert.equal(section.type, 'collapsible')
  assert.equal(section.expanded, false)
  const [donut, table] = section.children
  assert.equal(donut.kind, 'donut')
  assert.deepEqual(donut.categories, { $: 'data.breakdown.categoriesZh' })
  assert.deepEqual(donut.series[0].values, { $: 'data.breakdown.values' })
  assert.equal(table.type, 'keyValue')
  assert.deepEqual(table.items.map((row) => row[1]), [
    { $: 'data.breakdown.systemText' },
    { $: 'data.breakdown.toolsText' },
    { $: 'data.breakdown.messageText' },
    { $: 'data.breakdown.idleText' },
  ])
})

test('view: trend controls preserve action values behind settings and the chart retains both series', async () => {
  const { h } = fullHost()
  const { view } = await h.view('context', { sessionId: 's1' })
  const trend = page(view, 1)
  const [granularity, mode] = trend[1].children[0].children
  assert.equal(granularity.id, 'trend-granularity')
  assert.deepEqual(granularity.selected, { $: 'data.tabs.ui.granularity' })
  assert.deepEqual(granularity.options.map(o => o.value), ['turn', 'step'])
  assert.equal(mode.id, 'trend-mode')
  assert.deepEqual(mode.options.map(o => o.value), ['total', 'delta'])
  const line = trend[0].children[1]
  assert.equal(line.kind, 'line')
  assert.deepEqual(line.categories, { $: 'data.tabs.trend.labels' })
  assert.deepEqual(line.series.map(row => row.values), [{ $: 'data.tabs.trend.inputValues' }, { $: 'data.tabs.trend.outputValues' }])
  assert.deepEqual(trend[2].items, { $: 'data.tabs.trend.itemsZh' })
  assert.deepEqual(trend[1].children[1].text, { $: 'data.tabs.trend.axis.zh' })
})

test('view: the compaction page carries the state, the history and the advice', async () => {
  const { h } = fullHost()
  const { view } = await h.view('context', { sessionId: 's1' })
  const compaction = page(view, 5)
  assert.deepEqual(compaction.map((n) => n.type), ['keyValue', 'collapsible', 'callout'])
  assert.deepEqual(compaction[0].items.map((row) => row[1]), [
    { $: 'data.status.textZh' },
    { $: 'data.status.tokens' },
    { $: 'data.status.count' },
  ])
  const section = compaction[1]
  assert.equal(section.expanded, true)
  assert.deepEqual(section.label, { $: 'data.compactions.labelZh' })
  assert.deepEqual(section.children[0].items, { $: 'data.compactions.itemsZh' })
  assert.deepEqual(section.children[1].text, { $: 'data.compactions.totalTextZh' })
})

test('view: the model section is one list of three rows', async () => {
  const { h } = fullHost()
  const { view } = await h.view('context', { sessionId: 's1' })
  // Overview folds in order: breakdown, activity, commands, model details.
  const list = page(view, 0)[7].children[0]
  assert.equal(list.type, 'list')
  assert.deepEqual(list.items, { $: 'data.model.rowsZh' })
})

test('view: refresh and copy are the two actions', async () => {
  const { h } = fullHost()
  const { view } = await h.view('context', { sessionId: 's1' })
  const actions = view.children[1]
  assert.equal(actions.type, 'actions')
  assert.deepEqual(actions.items.map((i) => i.action), ['refresh', 'copy'])
  assert.deepEqual(view.children[2].text, { $: 'data.footnote.zh' })
})

test('view: the tools page switches the sort and lists the calls', async () => {
  const { h } = fullHost()
  const { view } = await h.view('context', { sessionId: 's1' })
  const tools = page(view, 2)
  assert.deepEqual(tools.map((n) => n.type), ['options', 'keyValue', 'list', 'text', 'text'])
  assert.equal(tools[0].id, 'tool-sort')
  assert.deepEqual(tools[0].selected, { $: 'data.tabs.ui.toolSort' })
  assert.deepEqual(tools[0].options.map((o) => o.value), ['size', 'count', 'name'])
  assert.deepEqual(tools[2].items, { $: 'data.tabs.tools.itemsZh' })
  // The host has no per-tool size, so the page says what it ranks by.
  assert.deepEqual(tools[4].text, { $: 'data.tabs.tools.note.zh' })
})

test('view: the files page lists the touched files behind a sort switch', async () => {
  const { h } = fullHost()
  const { view } = await h.view('context', { sessionId: 's1' })
  const files = page(view, 3)
  assert.deepEqual(files.map((n) => n.type), ['options', 'keyValue', 'list', 'text', 'text'])
  assert.equal(files[0].id, 'file-sort')
  assert.deepEqual(files[0].selected, { $: 'data.tabs.ui.fileSort' })
  assert.deepEqual(files[0].options.map((o) => o.value), ['count', 'lines', 'latest'])
  assert.deepEqual(files[2].items, { $: 'data.tabs.files.itemsZh' })
})

test('view: the events and fleet pages both list, newest first', async () => {
  const { h } = fullHost()
  const { view } = await h.view('context', { sessionId: 's1' })
  const events = page(view, 4)
  assert.deepEqual(events.map((n) => n.type), ['keyValue', 'list', 'text', 'text'])
  assert.deepEqual(events[1].items, { $: 'data.tabs.events.itemsZh' })
  const fleet = page(view, 6)
  assert.deepEqual(fleet.map((n) => n.type), ['keyValue', 'list', 'text', 'text', 'text', 'text', 'text', 'text', 'list', 'text'])
  assert.deepEqual(fleet[1].items, { $: 'data.tabs.fleet.itemsZh' })
})

test('view: every page keeps to the budget on its own', async () => {
  const { h } = fullHost()
  const { view, stats } = await h.view('context', { sessionId: 's1' })
  for (const [index, section] of pages(view).entries()) {
    const types = [...walkTypes(section)]
    assert.ok(types.length <= 40, `${section.label} draws ${types.length} components`)
    void index
  }
  // Seven pages in one payload is the trade for a free tab switch: stay well
  // inside the 32 KiB the panel surface allows.
  assert.ok(stats.bytes <= 32 * 1024, `payload ${stats.bytes} bytes`)
})

test('view: every binding resolves in the payload, in both locales', async () => {
  const { h } = fullHost()
  const feed = h.subscribe('context', { sessionId: 's1' })
  assert.deepEqual(feed.errors, [], 'the data feed is clean')
  for (const locale of ['zh-CN', 'en-US']) {
    const { view } = await h.view('context', { sessionId: 's1' }, { locale })
    const paths = bindings(view)
    assert.ok(paths.length >= 40, `the view binds ${paths.length} paths`)
    for (const path of paths) {
      const value = resolve(feed.data, path)
      assert.notEqual(value, undefined, `${path} resolves in the payload (${locale})`)
    }
  }
  feed.stop()
})

test('data: level thresholds and the tone/word each one picks', async () => {
  assert.deepEqual([0.59, 0.6, 0.85, 0.86].map(level), ['ok', 'warn', 'warn', 'danger'])
  assert.equal(level(ratio(1, 0)), 'unknown')
  const at = (tokens) => contextData({ pressure: { pressureTokens: tokens, estimated: false }, contextWindow: 1_000_000, compaction: null, turns: [], hasSession: true })
  assert.deepEqual([at(100_000), at(700_000), at(900_000)].map((d) => [d.usage.level, d.usage.tone, d.badge.text]), [
    ['ok', 'good', '正常'],
    ['warn', 'warn', '偏高'],
    ['danger', 'bad', '危险'],
  ])
  assert.equal(at(900_000).notice.zh, '上下文已满，建议压缩或新开会话')
  assert.equal(at(900_000).notice.tone, 'bad')
  assert.equal(contextData({ pressure: null, contextWindow: 1_000_000, compaction: null, turns: [], hasSession: true }).badge.text, '未知')
})

test('data: the idle bucket closes the donut up to the window', async () => {
  const { h } = fullHost()
  const feed = h.subscribe('context', { sessionId: 's1' })
  const { breakdown } = feed.data
  assert.deepEqual(breakdown.values, [12_000, 38_000, 582_000, 368_000])
  assert.equal(breakdown.systemText, '12k · 1%')
  assert.equal(breakdown.totalText, '1M tokens')
  assert.equal(breakdown.known, true)
  feed.stop()
})

test('data: turns keep twelve labels, twelve values and bounded detail rows', async () => {
  const { h } = fullHost()
  const feed = h.subscribe('context', { sessionId: 's1' })
  assert.equal(feed.data.turns.labels.length, 12)
  assert.equal(feed.data.turns.inputValues.length, 12)
  assert.equal(feed.data.turns.rows.length, 4)
  assert.deepEqual(feed.data.turns.rows[3].slice(0, 1), ['12'])
  assert.equal(feed.data.turns.count, 12)
  assert.equal(feed.data.turns.caption.zh, '最近 4 轮明细 · 共 12 轮')
  feed.stop()
})

test('data: the model row shows what the session would actually send', async () => {
  const { s1, h } = fullHost()
  assert.deepEqual(requestInfo(s1), { name: 'DSH-chat', window: 1_000_000, requestLimit: 64_000, requestLimitKind: 'output', provider: 'deepseek' })
  const { view } = await h.view('context', { sessionId: 's1' })
  assert.deepEqual(page(view, 0)[7].children[0].items, { $: 'data.model.rowsZh' })
  const feed = h.subscribe('context', { sessionId: 's1' })
  assert.deepEqual(feed.data.model.rowsZh.map((r) => r.trailing), ['DSH-chat', '1M tokens', '64k tokens', '每 1M'])
  assert.equal(feed.data.model.rateZh, '未收录价目，可配 pricingModels')
  const priced = modelRates('deepseek-v4-pro', { at: Date.UTC(2026, 11, 1, 23), peakMode: 'offpeak' })
  assert.equal(priced.priced, true)
  assert.equal(priced.rates.cacheMiss, 0.66)
  assert.equal(priced.vendor, 'DeepSeek')
  feed.stop()
})

test('degrade: no sessionProjections still renders, and says the numbers are estimated', () => {
  const s1 = fakeSession('s1', [call(1, 400_000, 100_000, 2_000)])
  const feed = host({ sessions: [s1] }).subscribe('context', { sessionId: 's1' })
  assert.deepEqual(feed.errors, [])
  assert.equal(feed.data.usage.fraction, 0.502, 'prompt + answer over the model window')
  assert.equal(feed.data.usage.percent, '50%')
  assert.equal(feed.data.usage.ratioText, '502k/1M')
  assert.equal(feed.data.footnote.zh.startsWith('估算值'), true)
  assert.equal(feed.data.notice.zh.endsWith('（估算值）'), true, 'the advice line carries the caveat too')
  assert.equal(feed.data.source.zh, '估算')
  assert.equal(feed.data.source.tone, 'warn')
  assert.equal(feed.data.breakdown.systemText, '—')
  feed.stop()
})

test('degrade: nothing readable at all is an em dash, not a throw', () => {
  const feed = host({ sessions: [] }).subscribe('context', { sessionId: 'missing' })
  assert.deepEqual(feed.errors, [])
  assert.equal(feed.data.usage.percent, '—')
  // The host drops nulls out of the emitted payload, so "no fraction" arrives as undefined.
  assert.equal(feed.data.usage.fraction, undefined)
  assert.equal(feed.data.footnote.zh, '没有可读的上下文数据')
  const data = contextData({ pressure: null, contextWindow: null, compaction: null, turns: [], hasSession: false })
  assert.equal(data.usage.fraction, null, 'the pure view keeps an explicit null')
  assert.equal(data.footnote.zh, '打开一个对话查看上下文')
  assert.equal(stripData(data, 'zh').text, '上下文 —')
  feed.stop()
})

test('compaction: start, prune and end fill the history the panel draws', () => {
  const s1 = fakeSession('s1', [call(1, 1_000, 0, 200)])
  const h = host({ sessions: [s1], services: { sessionProjections: projections(PRESSURE) } })
  const feed = h.subscribe('context', { sessionId: 's1' })
  assert.equal(feed.data.compactions.count, 0)
  assert.equal(feed.data.compactions.labelZh, '压缩历史')
  h.emitEvent('session/event', s1, { type: 'compaction/start', data: { compactionId: 'c1', turn: 2 } })
  assert.equal(feed.data.status.textZh, '压缩中…')
  assert.equal(feed.data.badge.text, '压缩中')
  assert.equal(feed.data.badge.tone, 'info')
  h.emitEvent('session/event', s1, { type: 'compaction/prune', data: { shadowedTokenCount: 120_000, turn: 2 }, time: 1_700_000_000_000 })
  h.emitEvent('session/event', s1, { type: 'compaction/summary', data: { shadowedTokenCount: 30_000, turn: 2 }, time: 1_700_000_060_000 })
  assert.equal(feed.data.compactions.count, 2)
  assert.equal(feed.data.compactions.limit, COMPACTION_HISTORY)
  assert.equal(feed.data.compactions.labelZh, '压缩历史 · 2 次')
  assert.deepEqual(feed.data.compactions.itemsZh.map((i) => i.title), ['释放 30k', '释放 120k'])
  assert.deepEqual(feed.data.compactions.itemsZh.map((i) => i.subtitle), ['摘要 · 第 2 轮', 'prune · 第 2 轮'])
  assert.equal(feed.data.compactions.totalTextZh, '共 2 次，累计释放 150k tokens')
  h.emitEvent('session/event', s1, { type: 'compaction/end', data: { compactionId: 'c1', turn: 2 } })
  assert.equal(feed.data.status.textZh, '释放 30k', 'the release stays visible after the end')
  assert.equal(feed.data.badge.text, '偏高', 'the badge falls back to the level word')
  feed.stop()
})

test('copy: the action answers with a copy effect and a toast', async () => {
  const { h } = fullHost()
  const { effects, issues } = await h.invoke('context', { surface: 'panel', action: 'copy', scope: { sessionId: 's1' } })
  assert.deepEqual(issues, [])
  assert.deepEqual(effects.map((e) => e.type), ['copy', 'toast'])
  assert.equal(effects[0].text.split('\n')[0], '上下文 63% · 632k/1M')
  assert.equal(effects[1].text, '已复制')
})

test('refresh: the action answers with a refresh effect', async () => {
  const { h } = fullHost()
  const { effects, issues } = await h.invoke('context', { surface: 'panel', action: 'refresh', scope: { sessionId: 's1' } })
  assert.deepEqual(issues, [])
  assert.equal(effects.length, 1)
  assert.equal(effects[0].type, 'refresh')
})

test('strip: one short line, cut down when it does not fit', () => {
  const { h } = fullHost()
  const strip = h.subscribe('context-strip', { sessionId: 's1' })
  assert.deepEqual(strip.data, { text: '上下文 63% · 632k/1M', icon: 'chart' })
  assert.ok([...strip.data.text].length <= 24)
  strip.stop()

  const wide = { usage: { percent: '100%', fraction: 1, ratioText: '963.45k/1.0000M', pressure: '963k' } }
  assert.deepEqual(stripData(wide, 'zh').text, '100% · 963k')
  assert.deepEqual(stripData(wide, 'en').text, '100% · 963k')
  assert.ok([...stripData(wide, 'en').text].length <= 24)
})

test('pure view: no input still builds a renderable tree, and the summary still reads', () => {
  const view = contextView({}, { locale: 'zh' })
  assert.equal(view.v, 2)
  assert.deepEqual(topTypes(view), ['tabs', 'actions', 'text'])
  assert.equal(pages(view).length, 7)
  const data = contextData({})
  assert.equal(data.turns.labels.length, 0)
  assert.equal(data.usage.tone, 'muted')
  assert.equal(percent(null), '—')
  assert.deepEqual([980, 12_400, 186_000, 1_250_000].map(compact), ['980', '12.4k', '186k', '1.25M'])
  const text = summaryText(data, 'zh')
  assert.equal(text.split('\n').length, 4)
  assert.equal(text.startsWith('上下文 — · —'), true)
})

test('view v1: chosen when the app cannot draw the v2 catalog', async () => {
  const { h } = fullHost()
  const old = await h.view('context', { sessionId: 's1' }, { components: V1_COMPONENTS })
  const forced = await h.view('context', { sessionId: 's1' }, { viewVersion: 1 })
  const modern = await h.view('context', { sessionId: 's1' })
  assert.equal(old.view.v, undefined, 'v1 omits the version key, which the app reads as 1')
  assert.equal(forced.view.v, undefined)
  assert.equal(modern.view.v, 2)
  assert.equal(old.view.type, 'stack')
})

test('view v1: uses only components view v1 has, no v2 property', async () => {
  const { h } = fullHost()
  const { view } = await h.view('context', { sessionId: 's1' }, { components: V1_COMPONENTS })
  const used = [...new Set(walkTypes(view))]
  const illegal = used.filter((type) => !V1_COMPONENTS.includes(type))
  assert.deepEqual(illegal, [], `v1-only catalog: ${V1_COMPONENTS.join(',')}`)
  const progress = view.children[1]
  assert.equal(progress.type, 'progress')
  assert.equal(progress.shape, undefined, 'no ring at v1')
  assert.equal(view.children[0].children[3].trend, undefined, 'no metric trend at v1')
})

test('view v1: the same seven pages, as one scroll of sections', async () => {
  const { h } = fullHost()
  const { view } = await h.view('context', { sessionId: 's1' }, { components: V1_COMPONENTS })
  assert.deepEqual(view.children.map((child) => child.type), [
    'row', // 1 four metrics
    'progress', // 2 bar in place of the ring
    'callout', // 3 level word (was a badge)
    'callout', // 4 advice
    'text', // 5 heading「分区构成」
    'chart', // 6 donut
    'keyValue', // 7 the four buckets
    'text', // 8 heading「最近 12 轮」
    'options', // 9 granularity
    'options', // 10 total vs delta
    'chart', // 11 line
    'list', // 12 wrapped turn detail
    'text', // 13 heading「工具」
    'options', // 14 tool sort
    'keyValue', // 15 tool totals
    'list', // 16 the tools themselves
    'text', // 17 tool caption
    'text', // 18 what the ranking is
    'text', // 19 heading「文件」
    'options', // 20 file sort
    'list', // 21 the files themselves
    'text', // 22 file caption
    'text', // 23 where the paths come from
    'text', // 24 heading「事件」
    'list', // 25 recent events
    'text', // 26 event caption
    'text', // 27 the cap on events
    'text', // 28 heading「编队」
    'list', // 29 live sessions
    'text', // 30 fleet caption
    'text', // 31 when the fleet is empty
    'text', // 32 heading「压缩历史」
    'steps', // 33 history (was a timeline/list)
    'text', // 34 freed total
    'list', // 35 model and window
    'actions', // 36 refresh + copy
    'text', // 37 archive status
    'text', // 38 retained numeric insights
    'text', // 39 footnote
  ])
  assert.equal(view.children[4].text, '**分区构成**')
  assert.equal(view.children[12].text, '**工具**')
  assert.deepEqual(view.children[13].id, 'tool-sort')
  assert.deepEqual(view.children[36].text, { $: 'data.tabs.fleet.archiveStatusZh' })
  assert.deepEqual(view.children[37].text, { $: 'data.tabs.fleet.insightsZh' })
})

test('view v1: every binding resolves in the payload, in both locales', async () => {
  const { h } = fullHost()
  const feed = h.subscribe('context', { sessionId: 's1' })
  for (const locale of ['zh-CN', 'en-US']) {
    const { view } = await h.view('context', { sessionId: 's1' }, { components: V1_COMPONENTS, locale })
    const paths = bindings(view)
    assert.ok(paths.length >= 20, `the v1 view binds ${paths.length} paths`)
    for (const path of paths) {
      assert.notEqual(resolve(feed.data, path), undefined, `${path} resolves in the payload (${locale})`)
    }
  }
  feed.stop()
})

test('view v1: the compaction history rides on steps with times and kinds', async () => {
  const { h } = fullHost()
  const { view } = await h.view('context', { sessionId: 's1' }, { components: V1_COMPONENTS })
  const steps = view.children[32]
  assert.equal(steps.type, 'steps')
  assert.deepEqual(steps.items, { $: 'data.compactions.stepsZh' })
  const data = contextData({ compaction: { active: false, history: [
    { kind: 'prune', turn: 11, tokens: 88_000, at: 1_764_600_000_000 },
    { kind: 'summary', turn: 5, tokens: 30_000, at: 1_764_300_000_000 },
  ] }, hasSession: true })
  assert.equal(data.compactions.stepsZh.length, 2)
  assert.equal(data.compactions.stepsZh[0].status, 'done')
  assert.equal(data.compactions.stepsZh[0].detail, 'prune · 第 11 轮')
  assert.equal(data.compactions.stepsZh[0].label.endsWith('释放 88k'), true)
})

test('manifest: a live strip and a live panel, both ready', () => {
  const row = host().contributions()
  assert.equal(row.state, 'ok')
  assert.deepEqual(row.issues, [])
  assert.deepEqual(row.contributes.panels, [
    { id: 'context', title: '上下文', icon: 'chart', placement: ['session.tab', 'features'], ready: true, live: true },
  ])
  assert.deepEqual(row.contributes['composer.strip'], [
    { id: 'context-strip', icon: 'chart', text: null, panel: 'context', tappable: true, live: true, ready: true },
  ])
})
