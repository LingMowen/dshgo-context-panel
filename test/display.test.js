import assert from 'node:assert/strict'
import test from 'node:test'
import { contextData, contextView } from '../lib/view.js'
test('native trend uses wrapped list rows rather than four fixed columns', () => {
  const trend = contextView({}, {}).children[0].items[1].children
  assert.equal(trend.find(node => node.type === 'list')?.items.$, 'data.tabs.trend.itemsZh')
  const data = contextData({ series: { rows: [{ label: '1', input: 100, output: 10, cacheRead: 50 }] } })
  assert.match(data.tabs.trend.itemsZh[0].subtitle, /100.*10/)
  assert.match(data.tabs.trend.itemsZh[0].title, /50/)
})
test('display strings obey configured Unicode bounds and unknown source stays unknown', () => {
  const data = contextData({ config: { maxCommandChars: 16 }, model: { name: '😀'.repeat(100) }, tools: [{ name: 'tool'.repeat(100), count: 1 }] })
  assert.ok(Array.from(data.model.name).length <= 16)
  assert.ok(Array.from(data.tabs.tools.itemsZh[0].title).length <= 16)
  assert.equal(data.source.en, 'Unavailable')
  assert.deepEqual(data.breakdown.values, [])
})
test('breakdown separates unclassified pressure from truly free capacity', () => {
  const d = contextData({ hasSession: true, contextWindow: 1000, pressure: { pressureTokens: 600, system: 100, tools: 100, message: 200 } })
  assert.equal(d.breakdown.idle, '400')
  assert.equal(d.breakdown.unclassified, '200')
  assert.equal(d.breakdown.values.reduce((a, b) => a + b, 0), 1000)
})
test('fleet tab exposes retained 7/30-day insights and archive status', () => {
  const data = contextData({ insights: { enabled: true, records: 3, limit: 5, seven: { calls: 1, input: 200, output: 10, cacheRead: 50 }, thirty: { calls: 3, input: 500, output: 30, cacheRead: 100 } } })
  assert.match(data.tabs.fleet.insightsZh, /7.*1.*30.*3/s)
  assert.match(data.tabs.fleet.archiveStatusEn, /3.*5/)
})
