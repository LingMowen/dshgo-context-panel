// Generates the preview inputs from the plugin's own functions, so the PNGs the
// renderer draws are the panel the app would draw — never a hand-copied JSON.
// Run: node preview/export.mjs
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { contextData, contextView, stripData } from '../lib/view.js'

import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const here = resolve(process.env.DSHGO_PREVIEW_EXPORT_OUT || fileURLToPath(new URL(`export-${Date.now()}/`, import.meta.url)))

/** Twelve turns of a long chat: growing prompts, short answers, warming cache. */
const turns = Array.from({ length: 12 }, (_, i) => ({
  turn: i + 1,
  input: 20_000 + i * 46_000,
  output: 1_500 + i * 900,
  cacheRead: i < 2 ? 0 : i * 34_000,
}))

const pressure = {
  pressureTokens: 632_000,
  projectedTokens: 632_000,
  contextWindow: 1_000_000,
  system: 12_000,
  tools: 38_000,
  message: 582_000,
  estimated: false,
}

const compaction = {
  active: false,
  turn: 11,
  tokens: 118_000,
  at: 1_764_600_000_000,
  count: 3,
  error: null,
  history: [
    { kind: 'prune', turn: 11, tokens: 88_000, at: 1_764_600_000_000 },
    { kind: 'summary', turn: 5, tokens: 30_000, at: 1_764_300_000_000 },
    { kind: 'prune', turn: 3, tokens: 12_000, at: 1_764_000_000_000 },
  ],
}

const model = { name: 'DeepSeek-chat', window: 1_000_000, requestLimit: 64_000, provider: 'deepseek' }

// The four lists the extra pages draw. The shapes are the ones `collect.js`
// hands the panel, so the preview shows what the host would really pass.
const toolRows = [
  { name: 'read', count: 34 },
  { name: 'grep', count: 21 },
  { name: 'bash', count: 17 },
  { name: 'edit', count: 12 },
  { name: 'write', count: 6 },
  { name: 'web_fetch', count: 3 },
]

const fileRows = [
  { path: 'F:\\编程\\DSH\\DSHgo\\hub\\DSHgo-context-panel\\lib\\view.js', count: 9, lines: 845, last: 1_764_600_000_000 },
  { path: 'F:\\编程\\DSH\\DSHgo\\hub\\DSHgo-context-panel\\lib\\collect.js', count: 7, lines: 444, last: 1_764_590_000_000 },
  { path: 'F:\\编程\\DSH\\DSHgo\\hub\\DSHgo-context-panel\\test\\context.test.js', count: 6, lines: 517, last: 1_764_580_000_000 },
  { path: 'F:\\编程\\DSH\\DSHgo\\hub\\DSHgo-context-panel\\lib\\index.js', count: 4, lines: 119, last: 1_764_570_000_000 },
  { path: 'F:\\编程\\DSH\\DSHgo\\hub\\DSHgo-context-panel\\preview\\export.mjs', count: 3, lines: 130, last: 1_764_560_000_000 },
  { path: 'F:\\编程\\DSH\\DSHgo\\hub\\DSHgo-context-panel\\package.json', count: 2, lines: 49, last: 1_764_550_000_000 },
  { path: 'F:\\编程\\DSH\\DSHgo\\hub\\DSHgo-context-panel\\README.md', count: 1, lines: 88, last: 1_764_540_000_000 },
]

const EVENT_TYPES = [
  'assistant/message',
  'assistant/chunk',
  'tool-call',
  'tool-result',
  'compaction/prune',
  'request/context',
]
const eventRows = Array.from({ length: 20 }, (_, i) => ({
  type: EVENT_TYPES[i % EVENT_TYPES.length],
  seq: 1_286 - i,
  tokens: i % 3 === 0 ? 0 : 24_000 + i * 1_500,
  time: 1_764_600_000_000 - i * 75_000,
}))

const fleetRows = [
  { id: 'a1b2c3d4-0001', tokens: 632_000, fraction: 0.632, current: true },
  { id: 'e5f60718-0002', tokens: 214_000, fraction: 0.214, current: false },
  { id: '29a0b1c2-0003', tokens: null, fraction: null, current: false },
]

const data = contextData({
  pressure,
  contextWindow: 1_000_000,
  compaction,
  turns,
  hasSession: true,
  model,
  tools: toolRows,
  files: fileRows,
  events: eventRows,
  fleet: fleetRows,
})

/** Strip-budget proxy: the single line `stripData` returns. */
const stripView = (text) => ({
  v: 2,
  type: 'stack',
  children: [{ type: 'text', text }],
})

/** The renderer starts on the first tab/group. Reorder only the preview copy. */
const PAGE_NAMES = ['overview', 'trend', 'tools', 'files', 'events', 'compaction', 'fleet']

const pageView = (locale, index) => {
  const base = contextView({}, { locale })
  const tabs = base.children[0]
  if (index < 2) tabs.items = [tabs.items[index], ...tabs.items.filter((_, i) => i !== index)]
  else {
    const more = tabs.items[2]
    const accordion = more.children[0]
    accordion.items = [accordion.items[index - 2], ...accordion.items.filter((_, i) => i !== index - 2)]
    accordion.expanded = true
    tabs.items = [more, ...tabs.items.slice(0, 2)]
  }
  return base
}

const pageFiles = (locale) => {
  const suffix = locale.startsWith('en') ? 'en' : 'zh'
  return PAGE_NAMES.map((name, index) => [`view-page-${name}-${suffix}.json`, pageView(locale, index)])
}

const files = {
  'view-zh.json': contextView({}, { locale: 'zh-CN' }),
  'view-en.json': contextView({}, { locale: 'en-US' }),
  ...Object.fromEntries(pageFiles('zh-CN')),
  ...Object.fromEntries(pageFiles('en-US')),
  // The same data, drawn for an app that only has the v1 catalog.
  'view-v1-zh.json': contextView({}, { locale: 'zh-CN', viewVersion: 1 }),
  'view-v1-en.json': contextView({}, { locale: 'en-US', viewVersion: 1 }),
  // One payload serves both: the strings and arrays ship zh/en twins and each
  // view binds its own. The two files are written so either name works.
  'data-zh.json': data,
  'data-en.json': data,
  // The composer strip is data-only in the SDK ("Strips and turn notes have no
  // view", sdk/plugin-kit/index.d.ts:143): the app draws its own one-line bar
  // from stripData(). These two files are therefore a *proxy* view at strip
  // budget, so the renderer can show the text the strip carries — not the app's
  // real strip chrome.
  'view-strip-zh.json': stripView(stripData(data, 'zh-CN').text),
  'view-strip-en.json': stripView(stripData(data, 'en-US').text),
}

mkdirSync(here, { recursive: false })
for (const [name, value] of Object.entries(files)) {
  writeFileSync(new URL(name, pathToFileURL(here + '/')), `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' })
  process.stdout.write(`${name}: ${JSON.stringify(value).length} bytes\n`)
}
process.stdout.write(`usage ${data.usage.percent} ${data.usage.ratioText} · badge ${data.badge.text} · compactions ${data.compactions.count}\n`)
