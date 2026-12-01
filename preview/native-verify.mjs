// Real Flutter PluginView snapshots from this plugin's current public functions.
// Run from the plugin root with the prepared ASCII renderer checkout.
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { contextData, contextView, stripData } from '../lib/view.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const stamp = new Date().toISOString().slice(0, 10).replaceAll('-', '') + '-' + Date.now()
const renderer = process.env.DSHGO_PREVIEW_CHECKOUT || 'E:/dev/_preview_repo/DSH-Go'
const flutter = process.env.DSHGO_PREVIEW_FLUTTER || 'E:/DevCache/flutter/bin/flutter.bat'
const fontDir = process.env.DSH_TEST_FONT_DIR || 'E:/dev/_preview_repo/test-fonts'
const inputDir = path.resolve('E:/dev/_preview_repo/pj', `context-native-${stamp}`)
const nativeDir = path.resolve('E:/dev/preview-out', `context-native-${stamp}`)
const out = path.join(root, 'preview', `native-round-${stamp}`)
await fs.access(path.join(renderer, 'sdk/plugin-kit/bin/preview.mjs'))
await fs.access(flutter)
await fs.mkdir(inputDir, { recursive: false })
await fs.mkdir(out, { recursive: false })
const turns = Array.from({ length: 12 }, (_, i) => ({ turn: i + 1, input: 40000 + i * 40000, output: 1000 + i * 500, cacheRead: 20000 + i * 10000 }))
const data = contextData({
  hasSession: true, contextWindow: 1000000,
  pressure: { pressureTokens: 632000, contextWindow: 1000000, system: 12000, tools: 38000, message: 582000, estimated: false },
  model: { name: 'DeepSeek-chat', provider: 'deepseek', window: 1000000, requestLimit: 64000, requestLimitKind: 'output' },
  turns,
  tools: [{ name: 'read', count: 34 }, { name: 'grep', count: 21 }, { name: 'bash', count: 17 }],
  files: [{ path: '/workspace/context-panel/lib/view.js', count: 12, lines: 30, last: Date.now() }],
  events: [{ seq: 1286, type: 'assistant/message', turn: 12, time: Date.now() }, { seq: 1285, type: 'compaction/end', turn: 11, time: Date.now() - 60000 }],
  compaction: { active: false, turn: 11, tokens: 118000, at: Date.now() - 60000, count: 2, error: null, history: [{ kind: 'prune', turn: 11, tokens: 88000, at: Date.now() - 60000 }, { kind: 'summary', turn: 5, tokens: 30000, at: Date.now() - 120000 }] },
  fleet: [{ id: 'a1b2c3d4-0001', tokens: 632000, fraction: .632, current: true }, { id: 'e5f60718-0002', tokens: 214000, fraction: .214 }, { id: '29a0b1c2-0003', tokens: null, fraction: null }],
  insights: {
    enabled: true,
    records: 24,
    limit: 5000,
    error: null,
    seven: { calls: 8, partial: 1, input: 120000, output: 8000, cacheRead: 40000 },
    thirty: { calls: 24, partial: 2, input: 360000, output: 24000, cacheRead: 120000 },
    cost: {
      currency: 'USD',
      peak: 'auto',
      table: 167,
      source: { official: 3, aggregate: 164, checkedAt: '2026-12-01', unit: 'per 1M tokens' },
      seven: { total: 0.00187, priced: 7, unpriced: 1 },
      thirty: {
        total: 0.00612,
        priced: 21,
        unpriced: 3,
        models: [
          { model: 'deepseek-v4-pro', calls: 9, input: 980000, output: 62000, cost: 0.001185, priced: true },
          { model: 'claude-haiku-4-5-20251001', calls: 5, input: 240000, output: 12000, cost: 0.0012, priced: true },
          { model: 'qwen-max-latest', calls: 4, input: 180000, output: 9000, cost: 0.00086, priced: true },
          { model: 'gpt-5-mini', calls: 3, input: 120000, output: 5000, cost: 0.00052, priced: true },
          { model: 'my-fleet-model', calls: 2, input: 30000, output: 2000, cost: null, priced: false },
        ],
      },
    },
  },
})
const dataFile = path.join(inputDir, 'data.json')
await fs.writeFile(dataFile, JSON.stringify(data))
const pages = ['overview','trend','tools','files','events','compaction','fleet']
const jobs = pages.map((page, index) => ({ name: `${page}-zh-390`, index, locale: 'zh-CN', width: 390, height: 1600, scale: 1 }))
jobs.push({ name: 'trend-zh-320-scale13', index: 1, locale: 'zh-CN', width: 320, height: 1400, scale: 1.3 })
jobs.push({ name: 'overview-en-390', index: 0, locale: 'en-US', width: 390, height: 1600, scale: 1 })
const results = []
for (const job of jobs) {
  const view = contextView({}, { locale: job.locale })
  const tabs = view.children[0]
  if (job.index < 2) tabs.items = [tabs.items[job.index], ...tabs.items.filter((_, i) => i !== job.index)]
  else {
    const details = tabs.items[2]
    const nested = details.children[0]
    nested.expanded = true // Preview opens the selected accordion group; product starts collapsed.
    nested.items = [nested.items[job.index - 2], ...nested.items.filter((_, i) => i !== job.index - 2)]
    tabs.items = [details, ...tabs.items.slice(0, 2)]
  }
  const input = path.join(inputDir, `${job.name}.json`)
  const dest = path.join(nativeDir, job.name)
  await fs.writeFile(input, JSON.stringify(view))
  const child = spawnSync(process.execPath, [path.join(renderer, 'sdk/plugin-kit/bin/preview.mjs'), input, '--data', dataFile, '--out', dest, '--budget', 'panel', '--width', String(job.width), '--height', String(job.height), '--scale', String(job.scale), '--theme', 'both', '--lang', job.locale.startsWith('en') ? 'en' : 'zh', '--flutter', flutter], { cwd: renderer, env: { ...process.env, DSH_TEST_FONT_DIR: fontDir }, encoding: 'utf8', timeout: 120000, maxBuffer: 8 * 1024 * 1024 })
  await fs.writeFile(path.join(out, `${job.name}.log`), String(child.stdout ?? '') + String(child.stderr ?? ''))
  if (child.status !== 0) throw Error(`Flutter ${job.name} failed: status=${child.status}, error=${child.error?.message ?? 'none'}; log=${path.join(out, job.name + '.log')}`)
  const themes = []
  for (const theme of ['light','dark']) {
    const diagnostic = JSON.parse(await fs.readFile(path.join(dest, `${theme}.json`), 'utf8'))
    if (diagnostic.fatal) throw Error(`${job.name}/${theme}: native root fatal`)
    const png = `${job.name}-${theme}.png`
    await fs.copyFile(path.join(dest, `${theme}.png`), path.join(out, png))
    await fs.copyFile(path.join(dest, `${theme}.json`), path.join(out, `${job.name}-${theme}.json`))
    themes.push({ theme, png, diagnostic })
  }
  results.push({ ...job, status: child.status, themes })
  console.log(`Native ${job.name}: light/dark rendered (${results.length}/${jobs.length})`)
}
const report = { source: 'Actual Flutter App PluginView renderer with current plugin contextView/contextData fixture; not a physical-device, host-action or real strip chrome test', renderer, flutter, fontDir, inputDir, nativeDir, out, stripDataOnly: { zh: stripData(data, 'zh-CN'), en: stripData(data, 'en-US') }, results }
await fs.writeFile(path.join(out, 'native-verification.json'), JSON.stringify(report, null, 2))
console.log(JSON.stringify({ nativeJobs: results.length, screenshots: results.length * 2, out }))
