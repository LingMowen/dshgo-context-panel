// What the app draws: the panel view (structure, bound to data), the data
// model it binds to, and the one-line status strip. Pure functions of the
// numbers collect.js reads — no services, no clock beyond formatting the
// timestamps it is handed.
//
// Language lives in two places on purpose: labels are picked here from the
// locale the app sends, while the strings the *data* feed produces (compaction
// state, notice, footnote) travel in both languages and the view binds the
// right one. The same holds for arrays, which cannot carry a locale: the data
// model ships `…Zh` / `…En` twins and the view picks one.
import { clip, normalizeConfig } from './config.js'
import { mergePrices, modelRates } from './pricing.js'
import { COMPACTION_HISTORY, compact, level, percent, ratio, toneOf } from './collect.js'

const WORDS = {
  zh: {
    usage: '占用', window: 'tokens/窗口', remaining: '剩余可用',
    breakdown: '分区构成', system: '系统', tools: '工具', message: '消息', idle: '空闲',
    turns: '最近 12 轮', input: '输入', output: '输出', cache: '缓存命中', turn: '轮次',
    compaction: '压缩历史', model: '模型与窗口', modelName: '模型', modelWindow: '上下文窗口',
    requestLimit: '请求上限', refresh: '刷新', copy: '复制摘要', idleShort: '—',
    tokens: 'tokens',
  },
  en: {
    usage: 'Used', window: 'tokens/window', remaining: 'Left',
    breakdown: 'Breakdown', system: 'System', tools: 'Tools', message: 'Messages', idle: 'Idle',
    turns: 'Last 12 turns', input: 'Input', output: 'Output', cache: 'Cache hit', turn: 'Turn',
    compaction: 'Compaction', model: 'Model & window', modelName: 'Model', modelWindow: 'Context window',
    requestLimit: 'Request limit', refresh: 'Refresh', copy: 'Copy summary', idleShort: '—',
    tokens: 'tokens',
  },
}

/** zh unless the app's locale says otherwise. */
export function words(locale) {
  return typeof locale === 'string' && locale.toLowerCase().startsWith('en') ? WORDS.en : WORDS.zh
}

const isEn = (locale) => typeof locale === 'string' && locale.toLowerCase().startsWith('en')

/** Character count as the bridge counts it (code points, not UTF-16 units). */
const chars = (text) => [...text].length

/** The compaction metric: what just happened, or an em dash when idle. */
function compactionText(state, en) {
  if (state === null || state === undefined) return '—'
  if (state.active) return en ? 'Compacting…' : '压缩中…'
  if (state.error !== null && state.error !== undefined) return en ? 'Failed' : '失败'
  if (state.tokens > 0) return en ? `Freed ${compact(state.tokens)}` : `释放 ${compact(state.tokens)}`
  return '—'
}

/** 0.02 → "2%"; anything unanswerable is an em dash. */
const share = (part, whole) => (Number.isFinite(part) && Number.isFinite(whole) && whole > 0 ? percent(part / whole) : '—')

/** "12k · 2%" — the value and its share of the window in one cell. */
const pair = (part, whole) => `${compact(part)} · ${share(part, whole)}`

const LEVEL_WORDS = {
  ok: { zh: '正常', en: 'Normal' },
  warn: { zh: '偏高', en: 'High' },
  danger: { zh: '危险', en: 'Critical' },
  unknown: { zh: '未知', en: 'Unknown' },
}

/** HH:MM in the device's zone, or an em dash when there is no timestamp. */
function clockText(at) {
  if (!Number.isFinite(at) || at <= 0) return '—'
  const d = new Date(at)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** One compaction event as a `list` row. */
function compactionRow(entry, en) {
  const kind = entry.kind === 'summary' ? (en ? 'summary' : '摘要') : 'prune'
  const freed = entry.tokens > 0
    ? (en ? `Freed ${compact(entry.tokens)}` : `释放 ${compact(entry.tokens)}`)
    : (en ? 'Compacted, nothing freed' : '已压缩，未释放')
  return {
    title: freed,
    subtitle: entry.turn === null || entry.turn === undefined
      ? kind
      : (en ? `${kind} · turn ${entry.turn}` : `${kind} · 第 ${entry.turn} 轮`),
    trailing: clockText(entry.at),
    icon: 'archive',
    tone: 'muted',
  }
}

/** The same event as a `steps` item (the v1 stand-in for `timeline`). */
function compactionStep(entry, en) {
  const row = compactionRow(entry, en)
  const at = clockText(entry.at)
  return {
    label: at === '—' ? row.title : `${at} · ${row.title}`,
    status: 'done',
    detail: row.subtitle,
  }
}

/**
 * The data model the panel binds to. Numbers carry a formatted twin because
 * the view shows text, not raw counts.
 * @param {{ pressure: object | null, contextWindow: number | null,
 *   compaction: object | null, turns: Array<{ turn: number | null, input: number, output: number, cacheRead?: number }>,
 *   hasSession: boolean, model?: object | null }} input
 */
export function contextData({
  pressure = null,
  contextWindow = null,
  compaction = null,
  turns = [],
  hasSession = false,
  model = null,
  ui = null,
  series = null,
  // Bound under `toolRows` because `tools` is already the tool bucket of the
  // pressure reading a few lines down, and the two are different things.
  tools: toolRows = [],
  files = [],
  events = [],
  fleet = [],
  config = {},
  insights = null,
  counts = null,
  timing = null,
  commands = [],
}) {
  const limits = normalizeConfig(config)
  const text = (value) => clip(value, limits.maxCommandChars)
  if (model) model = { ...model, name: model.name == null ? null : text(model.name), provider: model.provider == null ? null : text(model.provider) }
  const stats = (row, days, en) => en
    ? days + 'd: ' + (row?.calls ?? 0) + ' calls · input ' + compact(row?.input ?? 0) + ' · output ' + compact(row?.output ?? 0) + ' · cache ' + compact(row?.cacheRead ?? 0) + ' · partial ' + (row?.partial ?? 0)
    : days + '天：' + (row?.calls ?? 0) + ' 次 · 输入 ' + compact(row?.input ?? 0) + ' · 输出 ' + compact(row?.output ?? 0) + ' · 缓存 ' + compact(row?.cacheRead ?? 0) + ' · 部分 ' + (row?.partial ?? 0)
  const archiveStatus = (en) => !insights?.enabled ? (en ? 'Archive disabled' : '归档未启用')
    : insights.error ? (en ? 'Archive error: ' : '归档错误：') + text(insights.error)
      : (en ? 'Retained ' : '保留 ') + insights.records + '/' + insights.limit + (en ? ' records · observed calls only' : ' 条 · 仅统计启用后观察到的调用')

  const duration = (ms) => {
    if (!Number.isFinite(ms) || ms < 0) return '—'
    if (ms < 1000) return ms + ' ms'
    if (ms < 60000) return (ms / 1000).toFixed(1) + ' s'
    return Math.floor(ms / 60000) + ' m ' + Math.round((ms % 60000) / 1000) + ' s'
  }
  // Counts and timings come straight from the event log, so they cover the whole
  // session rather than the trend window.
  const activityRows = (en) => {
    const c = counts ?? {}
    const t = timing ?? {}
    const rows = [
      [en ? 'Turns' : '轮次', String(c.turns ?? 0)],
      [en ? 'Steps' : '步骤', String(c.steps ?? 0)],
      [en ? 'Requests' : '请求', String(c.requests ?? 0)],
      [en ? 'Tool calls' : '工具调用', String(t.toolCalls ?? 0)],
      [en ? 'Commands' : '命令', String(c.commands ?? 0)],
      [en ? 'Compactions' : '压缩', String(c.compactions ?? 0)],
    ]
    const shadowed = c.shadowedTokens ?? 0
    if (shadowed > 0) rows.push([en ? 'Tokens shadowed' : '压缩遮蔽 token', compact(shadowed)])
    return rows
  }
  const timingText = (en) => {
    const t = timing ?? {}
    if (!t.ttftMs && !t.genMs && !t.toolMs) return en ? 'No timing sample yet' : '还没有耗时采样'
    const parts = []
    if (Number.isFinite(t.ttftMs)) parts.push((en ? 'First token ' : '首 token ') + duration(t.ttftMs))
    if (Number.isFinite(t.genMs)) parts.push((en ? 'generation ' : '生成 ') + duration(t.genMs))
    if (Number.isFinite(t.toolMs) && t.toolMs > 0) parts.push((en ? 'tools ' : '工具 ') + duration(t.toolMs) + ' (' + (t.toolCalls ?? 0) + (en ? ' calls)' : ' 次)'))
    return parts.join(' · ')
  }
  const commandItems = (en) => commands.map((row) => {
    const bits = []
    if (row.turn !== null && row.turn !== undefined) bits.push((en ? 'turn ' : '轮次 ') + row.turn)
    if (row.ms !== null && row.ms !== undefined) bits.push(duration(row.ms))
    if (row.failed) bits.push(en ? 'failed' : '失败')
    else if (row.exit !== null && row.exit !== undefined) bits.push((en ? 'exit ' : '退出 ') + row.exit)
    return { title: clip(row.cmd, limits.maxCommandChars), subtitle: bits.join(' · ') || '—', icon: 'history' }
  })

  const money = (value) => {
    const currency = text(insights?.cost?.currency ?? limits.pricingCurrency)
    if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
    if (value === 0) return '0 ' + currency
    if (value >= 0.01) return value.toFixed(2) + ' ' + currency
    if (value >= 0.0001) return value.toFixed(4) + ' ' + currency
    if (value >= 0.000001) return value.toFixed(6) + ' ' + currency
    return '<0.000001 ' + currency
  }
  const unitRate = (value) => (Number.isFinite(value) ? String(Number(value.toFixed(6))) : '—')
  const rateLine = (en, named = false) => {
    const raw = typeof model?.name === 'string' && model.name.trim() ? model.name.trim() : ''
    const label = raw ? clip(raw, 24) : (en ? 'Current model' : '当前模型')
    const head = named ? label + (en ? ' ' : ' ') : ''
    const info = modelRates(raw, {
      prices: mergePrices(limits.pricingModels),
      peakMode: limits.pricingPeak,
      currency: limits.pricingCurrency,
    })
    if (!info.priced) {
      return text(en
        ? `${head}no list price — set pricingModels`
        : `${head}未收录价目，可配 pricingModels`)
    }
    const unit = en ? 'per 1M' : '每 1M'
    const window = info.peak ? (en ? 'peak' : '峰时') : (en ? 'off-peak' : '谷时')
    const name = en ? 'list price' : '目录价'
    return text(en
      ? `${head}${name} (${window}, ${unit}): in $${unitRate(info.rates.cacheMiss)} · hit $${unitRate(info.rates.cacheHit)} · out $${unitRate(info.rates.output)} ${info.currency}`
      : `${head}${name}（${window}，${unit}）：未命中 $${unitRate(info.rates.cacheMiss)} · 命中 $${unitRate(info.rates.cacheHit)} · 输出 $${unitRate(info.rates.output)} ${info.currency}`)
  }
  const costTotal = (bucket, en) => {
    if (!insights?.enabled) return en ? 'Cost needs the local archive (archiveEnabled)' : '计费需要开启本地归档（archiveEnabled）'
    if (!bucket || (bucket.priced === 0 && bucket.unpriced === 0)) return en ? 'No calls in the last 7 days' : '最近 7 天没有可计价的调用'
    const head = (en ? 'Last 7 days ≈ ' : '最近 7 天约 ') + (bucket.priced > 0 ? money(bucket.total) : (en ? 'unpriced' : '未计价'))
    const tail = bucket.unpriced > 0 ? (en ? ` · ${bucket.unpriced} unpriced` : ` · ${bucket.unpriced} 次未计价`) : ''
    return head + tail
  }
  const costItems = (en) =>
    (insights?.cost?.thirty?.models ?? []).slice(0, 5).map((row) => ({
      title: text(row.model ?? (en ? 'Unknown model' : '未知模型')),
      subtitle: (en ? 'in ' : '入 ') + compact(row.input) + (en ? ' · out ' : ' · 出 ') + compact(row.output) + ' · ' + row.calls + (en ? ' calls' : ' 次'),
      trailing: row.priced ? money(row.cost) : (en ? 'unpriced' : '未计价'),
      icon: 'model',
      ...(row.priced ? {} : { tone: 'muted' }),
    }))
  const costNote = (en) => {
    const source = insights?.cost?.source
    if (!source) return ''
    const peak = insights?.cost?.peak
    const mode = peak === 'peak' ? (en ? 'peak rate' : '按峰时价') : peak === 'offpeak' ? (en ? 'off-peak rate' : '按谷时价') : (en ? 'peak/off-peak by call time' : '按调用时刻自动区分峰谷')
    const label = en
      ? `Prices per 1M tokens (${source.official} + ${source.aggregate}, checked ${source.checkedAt}), ${mode}. Estimate only — not a bill.`
      : `价目为每 1M tokens（${source.official} 与 ${source.aggregate}，${source.checkedAt} 核对），${mode}。此处仅为估算，不是账单。`
    return text(label)
  }

  const win = contextWindow ?? pressure?.contextWindow ?? null
  const tokens = pressure === null ? null : pressure.pressureTokens
  const r = ratio(tokens, win)
  const l = level(r)
  const estimated = pressure?.estimated === true
  const active = compaction?.active === true

  const windowTokens = Number.isFinite(win) && win > 0 ? win : null
  const remaining = windowTokens === null || tokens === null ? null : Math.max(0, windowTokens - tokens)
  const levelWord = LEVEL_WORDS[l] ?? LEVEL_WORDS.unknown

  // Buckets. Idle is the part of the window no bucket accounts for, so the
  // donut always adds up to the window instead of to the ring percentage.
  const system = pressure?.system
  const tools = pressure?.tools
  const message = pressure?.message
  const known = [system, tools, message].every((v) => Number.isFinite(v) && v >= 0)
  const idle = Number.isFinite(tokens) && windowTokens !== null ? Math.max(0, windowTokens - tokens) : null
  const unclassified = known && Number.isFinite(tokens) ? Math.max(0, tokens - system - tools - message) : 0
  const values = known ? [system, tools, message, idle ?? 0, ...(unclassified > 0 ? [unclassified] : [])] : []

  const unknown = { zh: '没有可读的上下文数据', en: 'No context data available' }
  const estimatedNote = { zh: '估算值：缺少 sessionProjections，按最近一次模型调用推算', en: 'Estimated: no sessionProjections, derived from the last model call' }
  const footnote = !hasSession ? { zh: '打开一个对话查看上下文', en: 'Open a chat to see its context' }
    : pressure === null ? unknown
      : estimated ? (pressure?.source === 'meter' ? { zh: '估算值：来自 tokenMeter，无分区数据', en: 'Estimated: tokenMeter, no breakdown available' } : estimatedNote)
        : { zh: '来自引擎的上下文投影', en: 'From the engine context projection' }

  // The notice is the panel's advice, so it follows the level, the compaction
  // state and the provenance rather than only the numbers.
  const notice = !hasSession ? { zh: '打开一个对话查看上下文占用', en: 'Open a chat to see how full its context is', tone: 'info' }
    : pressure === null ? { zh: '没有可读的上下文数据，稍后再试', en: 'No context data yet — try again in a moment', tone: 'info' }
      : active ? { zh: '正在压缩上下文，完成后占用会下降', en: 'Compacting — usage drops when it finishes', tone: 'info' }
        : l === 'danger' ? { zh: '上下文已满，建议压缩或新开会话', en: 'Context is nearly full — compact or start a new chat', tone: 'bad' }
          : l === 'warn' ? { zh: '上下文已过半，长对话注意及时压缩', en: 'Over half the window is used — compact before it grows', tone: 'warn' }
            : l === 'ok' ? { zh: '占用正常，可以继续对话', en: 'Plenty of room left', tone: 'good' }
              : { zh: '窗口大小未知，无法判断占用', en: 'Window size unknown, so usage cannot be judged', tone: 'info' }
  const suffix = estimated ? { zh: '（估算值）', en: ' (estimated)' } : { zh: '', en: '' }

  const history = Array.isArray(compaction?.history) ? compaction.history : []
  const freedTotal = history.reduce((sum, entry) => sum + (Number.isFinite(entry.tokens) ? entry.tokens : 0), 0)

  const rows = turns.map((row) => [
    row.turn === null || row.turn === undefined ? '—' : String(row.turn),
    compact(row.input),
    compact(row.output),
    compact(row.cacheRead ?? 0),
  ])
  const recentRows = rows.slice(-4)

  /* ── the other six tabs ──────────────────────────────────────────────────
   * The tab itself is the App's own page index, so only the four switches that
   * change *what* is listed live here: the plugin writes them, the options row
   * reads them back through `selected`, and the host re-emits on every change.
   */
  const granularity = ui?.granularity === 'step' ? 'step' : 'turn'
  const mode = ui?.trendMode === 'delta' ? 'delta' : 'total'
  const toolSort = ['size', 'count', 'name'].includes(ui?.toolSort) ? ui.toolSort : 'count'
  const fileSort = ['count', 'lines', 'latest'].includes(ui?.fileSort) ? ui.fileSort : 'count'

  // Trend: per-step or per-turn samples, cumulative (`total`) or the change (`delta`).
  const seriesRows = Array.isArray(series?.rows)
    ? series.rows
    : turns.slice(-12).map((row, i) => ({ label: String(row.turn ?? i + 1), input: row.input, output: row.output, cacheRead: row.cacheRead ?? 0 }))
  const trendRows = seriesRows.slice(-6).map((row) => [
    row.label,
    compact(row.input),
    compact(row.output),
    compact(row.cacheRead ?? 0),
  ])

  // Tools: per-tool size is not exposed by the host, so the ranking is by call
  // count and the total comes from the breakdown; the caption says so.
  const toolList = [...(Array.isArray(toolRows) ? toolRows : [])]
  toolList.sort(
    toolSort === 'name'
      ? (a, b) => String(a.name).localeCompare(String(b.name))
      : (a, b) => b.count - a.count || String(a.name).localeCompare(String(b.name)),
  )
  const toolCallsTotal = toolList.reduce((sum, tool) => sum + (Number.isFinite(tool.count) ? tool.count : 0), 0)
  const toolItems = (en) =>
    toolList.slice(0, 12).map((tool) => ({
      title: text(tool.name),
      subtitle:
        toolSort === 'size'
          ? `${en ? 'no size to rank' : '无体积可分'} · ${en ? 'by count' : '按次数'}`
          : en ? `${tool.count} calls` : `${tool.count} 次`,
      trailing: en ? `${tool.count}×` : `${tool.count} 次`,
      icon: 'tool',
    }))

  // Files: read/write targets parsed out of the session's tool calls.
  const fileList = [...(Array.isArray(files) ? files : [])]
  const fileCompare = {
    count: (a, b) => b.count - a.count || b.lines - a.lines,
    lines: (a, b) => b.lines - a.lines || b.count - a.count,
    latest: (a, b) => b.last - a.last || b.count - a.count,
  }[fileSort] ?? ((a, b) => b.count - a.count)
  fileList.sort(fileCompare)
  const shortPath = (path) => {
    const parts = String(path).split(/[\\/]/).filter(Boolean)
    return parts.length === 0 ? String(path) : parts[parts.length - 1]
  }
  const fileItems = (en) =>
    fileList.slice(0, 12).map((file) => ({
      title: text(shortPath(file.path)),
      subtitle: text(file.path),
      trailing: en
        ? `${file.count}×${file.lines > 0 ? ` · ${file.lines} ln` : ''}`
        : `${file.count} 次${file.lines > 0 ? ` · ${file.lines} 行` : ''}`,
      icon: 'document',
    }))

  // Events: the newest slice of the session log, newest first.
  const eventList = Array.isArray(events) ? events : []
  const eventItems = (en) =>
    eventList.map((event) => ({
      title: text(event.type),
      subtitle: `seq ${event.seq}${event.tokens > 0 ? ` · ${compact(event.tokens)} tokens` : ''}`,
      trailing: event.time === null
        ? '—'
        : new Date(event.time).toLocaleTimeString(en ? 'en-GB' : 'zh-CN', { hour: '2-digit', minute: '2-digit' }),
      icon: 'history',
    }))

  // Fleet: every live session, the current one first.
  const fleetList = Array.isArray(fleet) ? fleet : []
  const fleetItems = (en) =>
    fleetList.map((row) => ({
      title: `${row.id.slice(0, 8)}${row.current ? (en ? ' · current' : ' · 当前') : ''}`,
      subtitle: en ? `${compact(row.tokens)} tokens` : `${compact(row.tokens)} tokens`,
      trailing: row.fraction === null ? '—' : percent(row.fraction),
      icon: 'chat',
      tone: row.current ? 'good' : undefined,
    }))


  return {
    usage: {
      percent: percent(r),
      ratioText: tokens === null || windowTokens === null ? '—' : `${compact(tokens)}/${compact(windowTokens)}`,
      remainingText: remaining === null ? '—' : compact(remaining),
      remainingPercent: share(remaining, windowTokens),
      fraction: r === null ? null : Math.min(1, Math.max(0, r)),
      level: l,
      levelText: levelWord.zh,
      levelTextEn: levelWord.en,
      tone: toneOf(l),
      // The ring is the loudest element on the panel; an unknown level must not
      // read as "good", so it borrows the muted tone the v1 bar used.
      ringTone: toneOf(l),
      pressure: compact(tokens ?? Number.NaN),
      window: compact(windowTokens ?? Number.NaN),
    },
    badge: {
      text: active ? '压缩中' : levelWord.zh,
      textEn: active ? 'Compacting' : levelWord.en,
      tone: active ? 'info' : toneOf(l),
    },
    status: {
      active,
      status: active ? 'active' : 'idle',
      textZh: compactionText(compaction, false),
      textEn: compactionText(compaction, true),
      tokens: compact(compaction?.tokens ?? 0),
      count: Number.isInteger(compaction?.count) ? compaction.count : 0,
    },
    breakdown: {
      system: compact(system ?? Number.NaN),
      tools: compact(tools ?? Number.NaN),
      message: compact(message ?? Number.NaN),
      idle: compact(idle ?? Number.NaN),
      systemText: known ? pair(system, windowTokens) : '—',
      toolsText: known ? pair(tools, windowTokens) : '—',
      messageText: known ? pair(message, windowTokens) : '—',
      idleText: idle === null ? '—' : pair(idle, windowTokens),
      values,
      unclassified: compact(unclassified),
      categoriesZh: ['系统', '工具', '消息', '空闲', ...(unclassified > 0 ? ['未分类'] : [])],
      categoriesEn: ['System', 'Tools', 'Messages', 'Idle', ...(unclassified > 0 ? ['Unclassified'] : [])],
      totalText: windowTokens === null ? '—' : compact(windowTokens) + ' tokens',
      known,
    },
    turns: {
      labels: turns.map((row, i) => (row.turn === null || row.turn === undefined ? String(i + 1) : String(row.turn))),
      inputValues: turns.map((row) => row.input),
      outputValues: turns.map((row) => row.output),
      rows: recentRows,
      count: rows.length,
      lastInputText: turns.length === 0 ? '—' : compact(turns[turns.length - 1].input),
      caption: turns.length === 0
        ? { zh: '还没有模型调用', en: 'No model calls yet' }
        : { zh: `最近 ${recentRows.length} 轮明细 · 共 ${rows.length} 轮`, en: `Last ${recentRows.length} of ${rows.length} turns` },
    },
    compactions: {
      count: history.length,
      itemsZh: history.map((entry) => compactionRow(entry, false)),
      itemsEn: history.map((entry) => compactionRow(entry, true)),
      // The v1 view has no `timeline` (v2-only) and no `collapsible`, so the same
      // history rides on `steps`, which view v1 has had all along.
      stepsZh: history.map((entry) => compactionStep(entry, false)),
      stepsEn: history.map((entry) => compactionStep(entry, true)),
      labelZh: history.length === 0 ? `压缩历史` : `压缩历史 · ${history.length} 次`,
      labelEn: history.length === 0 ? `Compaction` : `Compaction · ${history.length}`,
      totalTextZh: history.length === 0
        ? '还没有压缩记录'
        : `共 ${history.length} 次，累计释放 ${compact(freedTotal)} tokens`,
      totalTextEn: history.length === 0
        ? 'No compaction yet'
        : `${history.length} events, ${compact(freedTotal)} tokens freed`,
      limit: COMPACTION_HISTORY,
    },
    model: {
      name: model?.name ?? '—',
      windowText: windowTokens === null ? '—' : `${compact(windowTokens)} tokens`,
      requestLimit: model?.requestLimit ?? null,
      requestLimitText: Number.isFinite(model?.requestLimit) && model.requestLimit > 0 ? `${compact(model.requestLimit)} tokens` : '—',
      provider: model?.provider ?? '—',
      rowsZh: [
        { title: '模型', subtitle: model?.provider ?? '—', trailing: model?.name ?? '—', icon: 'model' },
        { title: '上下文窗口', trailing: windowTokens === null ? '—' : `${compact(windowTokens)} tokens`, icon: 'storage' },
        { title: model?.requestLimitKind === 'output' ? '输出 token 上限' : '请求 token 上限', trailing: Number.isFinite(model?.requestLimit) && model.requestLimit > 0 ? `${compact(model.requestLimit)} tokens` : '—', icon: 'chart' },
        { title: '模型单价', subtitle: rateLine(false), trailing: '每 1M', icon: 'chart' },
      ],
      rowsEn: [
        { title: 'Model', subtitle: model?.provider ?? '—', trailing: model?.name ?? '—', icon: 'model' },
        { title: 'Context window', trailing: windowTokens === null ? '—' : `${compact(windowTokens)} tokens`, icon: 'storage' },
        { title: model?.requestLimitKind === 'output' ? 'Output token limit' : 'Request token limit', trailing: Number.isFinite(model?.requestLimit) && model.requestLimit > 0 ? `${compact(model.requestLimit)} tokens` : '—', icon: 'chart' },
        { title: 'List price', subtitle: rateLine(true), trailing: 'per 1M', icon: 'chart' },
      ],
      rateZh: rateLine(false),
      rateEn: rateLine(true),
    },
    notice: {
      zh: notice.zh + suffix.zh,
      en: notice.en + suffix.en,
      tone: notice.tone,
    },
    tabs: {
      ui: { granularity, trendMode: mode, toolSort, fileSort },
      activity: {
        rowsZh: activityRows(false),
        rowsEn: activityRows(true),
        timingZh: timingText(false),
        timingEn: timingText(true),
        commandsZh: commandItems(false),
        commandsEn: commandItems(true),
        count: commands.length,
        note: {
          zh: '统计覆盖本会话全部事件；命令取自工具调用参数，只在本机展示。',
          en: 'Counts cover the whole session; commands come from tool-call arguments and stay on this machine.',
        },
      },
      trend: {
        granularity,
        mode,
        count: seriesRows.length,
        labels: seriesRows.map((row) => row.label),
        inputValues: seriesRows.map((row) => row.input),
        outputValues: seriesRows.map((row) => row.output),
        rows: trendRows,
        itemsZh: trendRows.map(([label, input, output, cached]) => ({ title: '轮次 ' + label + ' · 缓存 ' + cached, subtitle: '输入 ' + input + ' · 输出 ' + output })),
        itemsEn: trendRows.map(([label, input, output, cached]) => ({ title: 'Turn ' + label + ' · cache ' + cached, subtitle: 'Input ' + input + ' · output ' + output })),
        caption: {
          zh: seriesRows.length === 0 ? '还没有可画的采样' : `最近 ${seriesRows.length} 个${granularity === 'step' ? '步骤' : '轮次'} · ${mode === 'delta' ? '增量' : '全量'}`,
          en: seriesRows.length === 0 ? 'Nothing to plot yet' : `Last ${seriesRows.length} ${granularity === 'step' ? 'steps' : 'turns'} · ${mode === 'delta' ? 'delta' : 'total'}`,
        },
        axis: { zh: '输入按整段提示计（含缓存读写），单位 tokens', en: 'Input counts the whole prompt (cache included), in tokens' },
      },
      tools: {
        count: toolList.length,
        calls: toolCallsTotal,
        itemsZh: toolItems(false),
        itemsEn: toolItems(true),
        sort: toolSort,
        totalText: pressure?.tools === null || pressure?.tools === undefined
          ? (hasSession ? '—' : '—')
          : `${compact(pressure.tools)} tokens`,
        caption: {
          zh: toolList.length === 0
            ? '本次会话还没有工具调用'
            : `${toolList.length} 个工具 · 共 ${toolCallsTotal} 次调用`,
          en: toolList.length === 0
            ? 'No tool call in this session yet'
            : `${toolList.length} tools · ${toolCallsTotal} calls`,
        },
        // No per-tool token figures exist in the host, so the ranking is honest
        // about what it is: call counts, not sizes.
        note: {
          zh: '工具定义体积由引擎整体给出（见概览的分区构成）；这里按调用次数排序，不是按体积。',
          en: 'Tool-definition size is only available as one total (see the overview donut); this list ranks call counts, not sizes.',
        },
      },
      files: {
        count: fileList.length,
        itemsZh: fileItems(false),
        itemsEn: fileItems(true),
        sort: fileSort,
        caption: {
          zh: fileList.length === 0 ? '还没有文件读写' : `${fileList.length} 个文件被读写`,
          en: fileList.length === 0 ? 'No file activity yet' : `${fileList.length} files touched`,
        },
        note: {
          zh: '从会话事件里的工具调用解析路径与行数，取不到就留空。',
          en: 'Paths and lines come from tool-call arguments in the session events; anything unparsable is left out.',
        },
      },
      events: {
        count: eventList.length,
        itemsZh: eventItems(false),
        itemsEn: eventItems(true),
        limit: 20,
        caption: {
          zh: eventList.length === 0 ? '还没有事件' : `最近 ${eventList.length} 条事件（最新在上）`,
          en: eventList.length === 0 ? 'No events yet' : `Last ${eventList.length} events, newest first`,
        },
        note: {
          zh: '只显示最近 20 条；tokens 是该事件自带的用量，没有就省略。',
          en: 'Only the newest 20 are shown; tokens appear when the event carries its own usage.',
        },
      },
      fleet: {
        insightsZh: stats(insights?.seven, 7, false) + '\n' + stats(insights?.thirty, 30, false),
        insightsEn: stats(insights?.seven, 7, true) + '\n' + stats(insights?.thirty, 30, true),
        archiveStatusZh: archiveStatus(false), archiveStatusEn: archiveStatus(true),
        costTotalZh: costTotal(insights?.cost?.seven, false), costTotalEn: costTotal(insights?.cost?.seven, true),
        costRateZh: rateLine(false, true), costRateEn: rateLine(true, true),
        costItemsZh: costItems(false), costItemsEn: costItems(true),
        costNoteZh: costNote(false), costNoteEn: costNote(true),
        count: fleetList.length,
        itemsZh: fleetItems(false),
        itemsEn: fleetItems(true),
        caption: {
          zh: fleetList.length === 0 ? '拿不到会话列表' : `${fleetList.length} 个会话`,
          en: fleetList.length === 0 ? 'Session list unavailable' : `${fleetList.length} sessions`,
        },
        note: {
          zh: '宿主没有暴露存活会话列表时这一页为空。',
          en: 'Empty when the host does not expose its live session list.',
        },
      },
    },

    source: {
      zh: pressure === null ? '不可用' : estimated ? '估算' : '引擎投影',
      en: pressure === null ? 'Unavailable' : estimated ? 'Estimated' : 'Projection',
      tone: estimated ? 'warn' : 'info',
    },
    footnote,
  }
}

/**
 * The panel as view **v2**: overview/trend tabs plus five More accordion groups.
 * The App owns tab/fold state, so every section ships in one payload and opening
 * it costs no round trip. Four options actions re-rank or re-fold live data.
 * Keep the complete tree within 120 nodes / depth 8 / 32 KiB; tests verify it.
 */
function v2View(caps) {
  const en = isEn(caps?.locale)
  const w = words(caps?.locale)
  const pick = (zh, enText) => (en ? enText : zh)
  const note = (path) => ({ type: 'text', tone: 'muted', text: { $: path } })
  // `options` in a panel: the tap invokes action `id` with `{ value }`, and the
  // App then follows whatever `selected` binds to, so the plugin is the state.
  const switchRow = (id, selected, choices) => ({
    type: 'options',
    id,
    selected: { $: selected },
    options: choices.map(([value, zh, enText]) => ({ label: pick(zh, enText), value })),
  })

  // Use native semantic styles only. The host owns typeface, theme and touch sizes.
  const card = (children, emphasis = false) => ({
    type: 'stack', style: { card: emphasis ? 'tinted' : 'surface', padding: 'M', gap: 'S' }, children,
  })
  const fold = (label, children) => ({ type: 'collapsible', label, expanded: false, children })
  const metric = (label, value, caption, extra = {}) => ({
    type: 'metric', label, value: { $: value }, ...(caption ? { caption: { $: caption } } : {}), ...extra,
  })
  const overview = [
    card([
      { type: 'row', style: { columns: [2, 1], gap: 'S', align: 'center' }, children: [
        metric(w.usage, 'data.usage.percent', 'data.usage.ratioText', { tone: { $: 'data.usage.tone' }, style: { size: 'display', weight: 'bold' } }),
        { type: 'text', text: { $: en ? 'data.badge.textEn' : 'data.badge.text' }, tone: { $: 'data.badge.tone' }, style: { size: 'body', weight: 'semibold' } },
      ] },
      { type: 'progress', value: { $: 'data.usage.fraction' }, max: 1, caption: { $: 'data.model.name' }, tone: { $: 'data.usage.ringTone' } },
    ], true),
    { type: 'row', style: { columns: 'equal', gap: 'S' }, children: [
      metric(w.remaining, 'data.usage.remainingText', 'data.usage.remainingPercent'),
      metric(w.input, 'data.turns.lastInputText', null, { trend: { $: 'data.turns.inputValues' } }),
    ] },
    { type: 'callout', text: { $: en ? 'data.notice.en' : 'data.notice.zh' }, tone: { $: 'data.notice.tone' }, style: { size: 'caption' } },
    note(en ? 'data.model.rateEn' : 'data.model.rateZh'),
    fold(w.breakdown, [
      { type: 'chart', kind: 'donut', categories: { $: en ? 'data.breakdown.categoriesEn' : 'data.breakdown.categoriesZh' }, series: [{ name: w.usage, values: { $: 'data.breakdown.values' } }], caption: { $: 'data.breakdown.totalText' } },
      { type: 'keyValue', items: [
        [w.system, { $: 'data.breakdown.systemText' }],
        [w.tools, { $: 'data.breakdown.toolsText' }],
        [w.message, { $: 'data.breakdown.messageText' }],
        [w.idle, { $: 'data.breakdown.idleText' }],
      ] },
    ]),
    fold(pick('事件统计', 'Activity'), [
      { type: 'keyValue', items: { $: en ? 'data.tabs.activity.rowsEn' : 'data.tabs.activity.rowsZh' } },
      note(en ? 'data.tabs.activity.timingEn' : 'data.tabs.activity.timingZh'),
    ]),
    fold(pick('命令排行', 'Commands'), [
      { type: 'list', items: { $: en ? 'data.tabs.activity.commandsEn' : 'data.tabs.activity.commandsZh' } },
      note(en ? 'data.tabs.activity.note.en' : 'data.tabs.activity.note.zh'),
    ]),
    fold(pick('模型详情', 'Model details'), [
      { type: 'list', items: { $: en ? 'data.model.rowsEn' : 'data.model.rowsZh' } },
      note(en ? 'data.source.en' : 'data.source.zh'),
    ]),
  ]

  const trend = [
    card([
      note(en ? 'data.tabs.trend.caption.en' : 'data.tabs.trend.caption.zh'),
      { type: 'chart', kind: 'line', categories: { $: 'data.tabs.trend.labels' }, series: [
        { name: w.input, values: { $: 'data.tabs.trend.inputValues' } },
        { name: w.output, values: { $: 'data.tabs.trend.outputValues' } },
      ], unit: w.tokens },
    ]),
    fold(pick('趋势设置', 'Trend settings'), [
      { type: 'row', style: { columns: 'equal', gap: 'S' }, children: [
        switchRow('trend-granularity', 'data.tabs.ui.granularity', [['turn', '轮次', 'Turns'], ['step', '步骤', 'Steps']]),
        switchRow('trend-mode', 'data.tabs.ui.trendMode', [['total', '全量', 'Total'], ['delta', '增量', 'Delta']]),
      ] },
      note(en ? 'data.tabs.trend.axis.en' : 'data.tabs.trend.axis.zh'),
    ]),
    { type: 'list', items: { $: en ? 'data.tabs.trend.itemsEn' : 'data.tabs.trend.itemsZh' } },
  ]

  const tools = [
    switchRow('tool-sort', 'data.tabs.ui.toolSort', [
      ['size', '按大小', 'By size'],
      ['count', '按次数', 'By calls'],
      ['name', '按名称', 'By name'],
    ]),
    {
      type: 'keyValue',
      items: [
        [pick('工具定义占用', 'Tool definitions'), { $: 'data.tabs.tools.totalText' }],
        [pick('调用总数', 'Calls'), { $: 'data.tabs.tools.calls' }],
        [pick('工具数', 'Tools'), { $: 'data.tabs.tools.count' }],
      ],
    },
    { type: 'list', items: { $: en ? 'data.tabs.tools.itemsEn' : 'data.tabs.tools.itemsZh' } },
    note(en ? 'data.tabs.tools.caption.en' : 'data.tabs.tools.caption.zh'),
    note(en ? 'data.tabs.tools.note.en' : 'data.tabs.tools.note.zh'),
  ]

  const files = [
    switchRow('file-sort', 'data.tabs.ui.fileSort', [
      ['count', '按次数', 'By calls'],
      ['lines', '按行数', 'By lines'],
      ['latest', '按最新', 'By time'],
    ]),
    {
      type: 'keyValue',
      items: [
        [pick('文件数', 'Files'), { $: 'data.tabs.files.count' }],
        [pick('排序', 'Sorted by'), { $: 'data.tabs.ui.fileSort' }],
      ],
    },
    { type: 'list', items: { $: en ? 'data.tabs.files.itemsEn' : 'data.tabs.files.itemsZh' } },
    note(en ? 'data.tabs.files.caption.en' : 'data.tabs.files.caption.zh'),
    note(en ? 'data.tabs.files.note.en' : 'data.tabs.files.note.zh'),
  ]

  const events = [
    {
      type: 'keyValue',
      items: [
        [pick('事件数', 'Events'), { $: 'data.tabs.events.count' }],
        [pick('显示上限', 'Shown at most'), { $: 'data.tabs.events.limit' }],
      ],
    },
    { type: 'list', items: { $: en ? 'data.tabs.events.itemsEn' : 'data.tabs.events.itemsZh' } },
    note(en ? 'data.tabs.events.caption.en' : 'data.tabs.events.caption.zh'),
    note(en ? 'data.tabs.events.note.en' : 'data.tabs.events.note.zh'),
  ]

  const compactionTab = [
    {
      type: 'keyValue',
      items: [
        [pick('状态', 'State'), { $: en ? 'data.status.textEn' : 'data.status.textZh' }],
        [pick('最近释放', 'Last freed'), { $: 'data.status.tokens' }],
        [pick('次数', 'Events'), { $: 'data.status.count' }],
      ],
    },
    {
      type: 'collapsible',
      label: { $: en ? 'data.compactions.labelEn' : 'data.compactions.labelZh' },
      expanded: true,
      children: [
        { type: 'list', items: { $: en ? 'data.compactions.itemsEn' : 'data.compactions.itemsZh' } },
        note(en ? 'data.compactions.totalTextEn' : 'data.compactions.totalTextZh'),
      ],
    },
    { type: 'callout', text: { $: en ? 'data.notice.en' : 'data.notice.zh' }, tone: { $: 'data.notice.tone' } },
  ]

  const fleetTab = [
    {
      type: 'keyValue',
      items: [
        [pick('会话数', 'Sessions'), { $: 'data.tabs.fleet.count' }],
        [pick('当前会话占用', 'This session'), { $: 'data.usage.percent' }],
      ],
    },
    { type: 'list', items: { $: en ? 'data.tabs.fleet.itemsEn' : 'data.tabs.fleet.itemsZh' } },
    note(en ? 'data.tabs.fleet.caption.en' : 'data.tabs.fleet.caption.zh'),
    note(en ? 'data.tabs.fleet.note.en' : 'data.tabs.fleet.note.zh'),
    note(en ? 'data.tabs.fleet.archiveStatusEn' : 'data.tabs.fleet.archiveStatusZh'),
    note(en ? 'data.tabs.fleet.insightsEn' : 'data.tabs.fleet.insightsZh'),
    { type: 'text', text: { $: en ? 'data.tabs.fleet.costTotalEn' : 'data.tabs.fleet.costTotalZh' } },
    note(en ? 'data.tabs.fleet.costRateEn' : 'data.tabs.fleet.costRateZh'),
    { type: 'list', items: { $: en ? 'data.tabs.fleet.costItemsEn' : 'data.tabs.fleet.costItemsZh' } },
    note(en ? 'data.tabs.fleet.costNoteEn' : 'data.tabs.fleet.costNoteZh'),
  ]

  return {
    v: 2,
    accent: 'app',
    type: 'stack',
    title: pick('上下文占用', 'Context usage'),
    style: { gap: 'S' },
    children: [
      {
        type: 'tabs',
        items: [
          { label: pick('概览', 'Overview'), children: overview },
          { label: pick('趋势', 'Trend'), children: trend },
          { label: pick('更多', 'More'), children: [{ type: 'accordion', items: [
            { label: pick('工具', 'Tools'), children: tools },
            { label: pick('文件', 'Files'), children: files },
            { label: pick('事件', 'Events'), children: events },
            { label: pick('压缩', 'Compact'), children: compactionTab },
            { label: pick('编队', 'Fleet'), children: fleetTab },
          ], expanded: false }] },
        ],
      },
      {
        type: 'actions',
        items: [
          { label: w.refresh, icon: 'refresh', action: 'refresh' },
          { label: w.copy, icon: 'copy', action: 'copy' },
        ],
      },
      { type: 'text', tone: 'muted', text: { $: en ? 'data.footnote.en' : 'data.footnote.zh' } },
    ],
  }
}

/**
 * The same ten regions as view **v1**. v1's catalog has no `collapsible`,
 * `divider`, `badge`, `tag`, `timeline`, `tabs`, `spacer` and no
 * `progress.shape` / `metric.trend` (they are parsed only at v2:
 * `dsh_ui_plugin_controls_model.dart:455` gates the whole control
 * catalog on `version >= 2`, `dsh_ui_plugin_model.dart:479` gates
 * `ring`). So each section opens as a bold `text` heading, the level word rides
 * on a `callout` (which has a `tone` in v1), the compaction history rides on
 * `steps`, and the ring falls back to the v1 progress bar.
 */
function v1View(caps) {
  const en = isEn(caps?.locale)
  const w = words(caps?.locale)
  const pick = (zh, enText) => (en ? enText : zh)
  const heading = (text) => ({ type: 'text', text: `**${text}**` })
  const note = (path) => ({ type: 'text', tone: 'muted', text: { $: path } })
  // `options` is in v1's catalog too, so the four switches keep working — they
  // just cannot live behind tabs, so the four pages they drive are sections in
  // one scroll instead.
  const switchRow = (id, selected, choices) => ({
    type: 'options',
    id,
    selected: { $: selected },
    options: choices.map(([value, zh, enText]) => ({ label: pick(zh, enText), value })),
  })

  return {
    type: 'stack',
    title: pick('上下文占用', 'Context usage'),
    children: [
      {
        type: 'row',
        children: [
          { type: 'metric', label: w.usage, value: { $: 'data.usage.percent' }, tone: { $: 'data.usage.tone' }, caption: { $: en ? 'data.usage.levelTextEn' : 'data.usage.levelText' } },
          { type: 'metric', label: w.window, value: { $: 'data.usage.ratioText' }, caption: { $: 'data.model.name' } },
          { type: 'metric', label: w.remaining, value: { $: 'data.usage.remainingText' }, caption: { $: 'data.usage.remainingPercent' } },
          { type: 'metric', label: w.input, value: { $: 'data.turns.lastInputText' }, caption: w.turns },
        ],
      },
      // v1 has no ring: the bar plus its caption carries the same two numbers.
      {
        type: 'progress',
        value: { $: 'data.usage.fraction' },
        max: 1,
        label: { $: 'data.usage.ratioText' },
        caption: { $: 'data.usage.percent' },
        tone: { $: 'data.usage.ringTone' },
      },
      { type: 'callout', text: { $: en ? 'data.badge.textEn' : 'data.badge.text' }, tone: { $: 'data.badge.tone' } },
      { type: 'callout', text: { $: en ? 'data.notice.en' : 'data.notice.zh' }, tone: { $: 'data.notice.tone' } },
      heading(w.breakdown),
      {
        type: 'chart',
        kind: 'donut',
        categories: { $: en ? 'data.breakdown.categoriesEn' : 'data.breakdown.categoriesZh' },
        series: [{ name: w.usage, values: { $: 'data.breakdown.values' } }],
        // No `unit` here: outside a `collapsible` the donut is 6.8px narrower and
        // the legend row overflows in zh. The keyValue below carries the units.
        caption: { $: 'data.breakdown.totalText' },
      },
      {
        type: 'keyValue',
        items: [
          [w.system, { $: 'data.breakdown.systemText' }],
          [w.tools, { $: 'data.breakdown.toolsText' }],
          [w.message, { $: 'data.breakdown.messageText' }],
          [w.idle, { $: 'data.breakdown.idleText' }],
        ],
      },
      heading(w.turns),
      switchRow('trend-granularity', 'data.tabs.ui.granularity', [
        ['turn', '轮次', 'Turns'],
        ['step', '步骤', 'Steps'],
      ]),
      switchRow('trend-mode', 'data.tabs.ui.trendMode', [
        ['total', '全量', 'Total'],
        ['delta', '增量', 'Delta'],
      ]),
      {
        type: 'chart',
        kind: 'line',
        categories: { $: 'data.tabs.trend.labels' },
        series: [
          { name: w.input, values: { $: 'data.tabs.trend.inputValues' } },
          { name: w.output, values: { $: 'data.tabs.trend.outputValues' } },
        ],
        unit: w.tokens,
        caption: { $: en ? 'data.tabs.trend.caption.en' : 'data.tabs.trend.caption.zh' },
      },
      {
        type: 'list',
        items: { $: en ? 'data.tabs.trend.itemsEn' : 'data.tabs.trend.itemsZh' },
      },
      heading(pick('工具', 'Tools')),
      switchRow('tool-sort', 'data.tabs.ui.toolSort', [
        ['size', '按大小', 'By size'],
        ['count', '按次数', 'By calls'],
        ['name', '按名称', 'By name'],
      ]),
      {
        type: 'keyValue',
        items: [
          [pick('工具定义占用', 'Tool definitions'), { $: 'data.tabs.tools.totalText' }],
          [pick('调用总数', 'Calls'), { $: 'data.tabs.tools.calls' }],
          [pick('工具数', 'Tools'), { $: 'data.tabs.tools.count' }],
        ],
      },
      { type: 'list', items: { $: en ? 'data.tabs.tools.itemsEn' : 'data.tabs.tools.itemsZh' } },
      note(en ? 'data.tabs.tools.caption.en' : 'data.tabs.tools.caption.zh'),
      note(en ? 'data.tabs.tools.note.en' : 'data.tabs.tools.note.zh'),
      heading(pick('文件', 'Files')),
      switchRow('file-sort', 'data.tabs.ui.fileSort', [
        ['count', '按次数', 'By calls'],
        ['lines', '按行数', 'By lines'],
        ['latest', '按最新', 'By time'],
      ]),
      { type: 'list', items: { $: en ? 'data.tabs.files.itemsEn' : 'data.tabs.files.itemsZh' } },
      note(en ? 'data.tabs.files.caption.en' : 'data.tabs.files.caption.zh'),
      note(en ? 'data.tabs.files.note.en' : 'data.tabs.files.note.zh'),
      heading(pick('事件', 'Events')),
      { type: 'list', items: { $: en ? 'data.tabs.events.itemsEn' : 'data.tabs.events.itemsZh' } },
      note(en ? 'data.tabs.events.caption.en' : 'data.tabs.events.caption.zh'),
      note(en ? 'data.tabs.events.note.en' : 'data.tabs.events.note.zh'),
      heading(pick('编队', 'Fleet')),
      { type: 'list', items: { $: en ? 'data.tabs.fleet.itemsEn' : 'data.tabs.fleet.itemsZh' } },
      note(en ? 'data.tabs.fleet.caption.en' : 'data.tabs.fleet.caption.zh'),
      note(en ? 'data.tabs.fleet.note.en' : 'data.tabs.fleet.note.zh'),
      heading(pick('压缩历史', 'Compaction')),
      { type: 'steps', items: { $: en ? 'data.compactions.stepsEn' : 'data.compactions.stepsZh' } },
      { type: 'text', tone: 'muted', text: { $: en ? 'data.compactions.totalTextEn' : 'data.compactions.totalTextZh' } },
      {
        type: 'list',
        items: { $: en ? 'data.model.rowsEn' : 'data.model.rowsZh' },
      },
      {
        type: 'actions',
        items: [
          { label: w.refresh, icon: 'refresh', action: 'refresh' },
          { label: w.copy, icon: 'copy', action: 'copy' },
        ],
      },
      note(en ? 'data.tabs.fleet.archiveStatusEn' : 'data.tabs.fleet.archiveStatusZh'),
      note(en ? 'data.tabs.fleet.insightsEn' : 'data.tabs.fleet.insightsZh'),
      { type: 'text', tone: 'muted', text: { $: en ? 'data.footnote.en' : 'data.footnote.zh' } },
    ],
  }
}

/**
 * Which view the talking app can draw. An explicit `caps.viewVersion` wins
 * (previews and tests use it); otherwise a `caps.components` list that lacks
 * `collapsible` means a v1-only app, and no list at all keeps the v2 panel —
 * the app on the other end of this plugin ships v2.
 */
function wantsV1(caps) {
  if (caps?.viewVersion === 1) return true
  if (caps?.viewVersion === 2) return false
  const known = Array.isArray(caps?.components) ? caps.components : undefined
  return known === undefined ? false : !known.includes('collapsible')
}

/** The panel, in the richest form the host can draw. */
export function contextView(scope, caps) {
  return wantsV1(caps) ? v1View(caps) : v2View(caps)
}

/** The text the copy button puts on the clipboard: the numbers, one per line. */
export function summaryText(data, locale) {
  const en = isEn(locale)
  const lines = [
    en ? `Context ${data.usage.percent} · ${data.usage.ratioText}` : `上下文 ${data.usage.percent} · ${data.usage.ratioText}`,
    `${en ? 'System' : '系统'} ${data.breakdown.system} · ${en ? 'Tools' : '工具'} ${data.breakdown.tools} · ${en ? 'Messages' : '消息'} ${data.breakdown.message}`,
    `${en ? 'Model' : '模型'} ${data.model.name} · ${en ? 'window' : '窗口'} ${data.model.windowText}`,
    en ? data.footnote.en : data.footnote.zh,
  ]
  return lines.join('\n').slice(0, 8000)
}

/**
 * The status-strip line (≤ 24 characters): 「上下文 63% · 632k/1M」, cut down to
 * 「63% · 632k」 when that does not fit.
 */
export function stripData(data, locale) {
  const en = isEn(locale)
  const w = words(locale)
  const short = w.idleShort
  // The host drops nulls on the way out, so an unknown fraction arrives as
  // undefined as well as null.
  if (data.usage.fraction === null || data.usage.fraction === undefined) return { text: en ? 'Context —' : '上下文 —', icon: 'chart' }
  const ratioPart = data.usage.ratioText
  const full = en ? `Context ${data.usage.percent} · ${ratioPart}` : `上下文 ${data.usage.percent} · ${ratioPart}`
  if (chars(full) <= 24) return { text: full, icon: 'chart' }
  const brief = `${data.usage.percent} · ${data.usage.pressure}`
  return { text: chars(brief) <= 24 ? brief : `${data.usage.percent} ${short}`, icon: 'chart' }
}
