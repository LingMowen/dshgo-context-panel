import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createArchive } from '../lib/archive.js'

// 2026-12-01 is a Tuesday: 00:00 UTC is off-peak, 02:00 UTC is a published peak window.
const now = Date.UTC(2026, 11, 1, 23)
const usage = { inputTokens: 100, cacheReadTokens: 50, outputTokens: 10 }
const event = (seq, hour = 0) => ({ type: 'assistant/message', seq, time: Date.UTC(2026, 11, 1, hour), data: { turn: seq, usage, content: 'DO NOT STORE PROMPT' } })
async function temporary(t) {
  const dir = await mkdtemp(join(tmpdir(), 'context-panel-cost-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return join(dir, 'archive.json')
}
const open = (path, extra = {}) => createArchive({ archiveEnabled: true, archivePath: path, ...extra }, { now: () => now })

test('archive keeps the model id and prices a call at the published off-peak rate', async (t) => {
  const path = await temporary(t)
  const store = open(path)
  await store.ready
  store.record('s1', event(1), 'deepseek-v4-pro')
  await store.flush()
  const cost = store.insights().cost
  assert.equal(cost.currency, 'USD')
  assert.equal(cost.peak, 'auto')
  assert.ok(cost.table > 100)
  assert.equal(cost.thirty.priced, 1)
  assert.equal(cost.thirty.unpriced, 0)
  // 50 cached × 0.022 + 100 fresh × 0.66 + 10 out × 1.98, per 1M tokens.
  assert.equal(cost.thirty.total, 0.000087)
  const row = cost.thirty.models[0]
  assert.equal(row.model, 'deepseek-v4-pro')
  assert.equal(row.vendor, 'DeepSeek')
  assert.equal(row.calls, 1)
  assert.equal(row.input, 150)
  assert.equal(row.cost, 0.000087)
})

test('peak windows charge the same call at the peak rate', async (t) => {
  const path = await temporary(t)
  const store = open(path)
  await store.ready
  store.record('s1', event(1, 2), 'deepseek-v4-pro')
  await store.flush()
  assert.equal(store.insights().cost.thirty.total, 0.000174)
})

test('a model outside the table stays unpriced instead of guessing', async (t) => {
  const path = await temporary(t)
  const store = open(path)
  await store.ready
  store.record('s1', event(1), 'some-unlisted-model')
  await store.flush()
  const cost = store.insights().cost
  assert.equal(cost.thirty.priced, 0)
  assert.equal(cost.thirty.unpriced, 1)
  assert.equal(cost.thirty.total, 0)
  assert.equal(cost.thirty.models[0].model, 'some-unlisted-model')
  assert.equal(cost.thirty.models[0].priced, false)
  assert.equal(cost.thirty.models[0].vendor, null)
})

test('a version 1 file without model ids still loads and counts as unknown', async (t) => {
  const path = await temporary(t)
  await writeFile(path, JSON.stringify({
    version: 1,
    records: [{ key: 'a'.repeat(64), session: 'b'.repeat(64), at: now - 3600000, input: 1000, output: 100, cacheRead: 0, committed: true }],
  }))
  const store = open(path)
  await store.ready
  assert.equal(store.insights().records, 1)
  const cost = store.insights().cost
  assert.equal(cost.thirty.unpriced, 1)
  assert.equal(cost.thirty.models[0].model, null)
})

test('config overrides change a price without touching the shipped table', async (t) => {
  const path = await temporary(t)
  const store = open(path, { pricingModels: { 'deepseek-v4-pro': { output: 0 } } })
  await store.ready
  store.record('s1', event(1), 'deepseek-v4-pro')
  await store.flush()
  // Cached 50 × 0.022 + fresh 100 × 0.66, output overridden to zero.
  assert.equal(store.insights().cost.thirty.total, 0.000067)
})

test('a long model id is clipped to 64 code points before it reaches disk', async (t) => {
  const path = await temporary(t)
  const store = open(path)
  await store.ready
  store.record('s1', event(1), 'm'.repeat(200))
  await store.flush()
  assert.equal(store.insights().cost.thirty.models[0].model, 'm'.repeat(64))
})
