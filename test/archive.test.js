import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createArchive } from '../lib/archive.js'
import { registerPrompts } from '../lib/prompts.js'
import { normalizeConfig, clip } from '../lib/config.js'

const now = Date.UTC(2026, 11, 1)
const event = (seq, days = 0) => ({ type: 'assistant/message', seq, time: now - days * 86400000, data: { turn: seq, usage: { inputTokens: 100, cacheReadTokens: 50, outputTokens: 10 }, content: 'DO NOT STORE PROMPT OR ARGUMENTS' } })
async function temporary(t) {
  const dir = await mkdtemp(join(tmpdir(), 'context-panel-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return join(dir, 'archive.json')
}
test('config normalization rejects coercion, clamps bounds and clips Unicode by code point', () => {
  const c = normalizeConfig({ maxNodes: Infinity, maxKeptTurns: -1, maxArchiveNodes: 999999, maxCommandChars: 'bad' })
  assert.equal(c.maxNodes, 2000); assert.equal(c.maxKeptTurns, 0); assert.equal(c.maxArchiveNodes, 20000)
  assert.equal(clip('😀😀😀😀', 3), '😀😀…')
})
test('archive disabled performs no writes and reports disabled', async (t) => {
  const path = await temporary(t)
  const store = createArchive({ archiveEnabled: false, archivePath: path }, { now: () => now })
  store.record('s', event(1)); await store.flush()
  assert.equal(store.insights().enabled, false)
  await assert.rejects(readFile(path), { code: 'ENOENT' })
})
test('archive persists only numeric summaries, deduplicates restart and rolls 7/30 days', async (t) => {
  const path = await temporary(t)
  const options = { archiveEnabled: true, archivePath: path, maxArchiveNodes: 10 }
  const store = createArchive(options, { now: () => now })
  await store.ready
  for (const [seq, days] of [[1, 1], [2, 10], [3, 31]]) store.record('private-session', event(seq, days))
  store.record('private-session', event(1, 1)); await store.flush()
  const stats = store.insights()
  assert.equal(stats.seven.calls, 1); assert.equal(stats.thirty.calls, 2)
  assert.equal(stats.thirty.input, 300); assert.equal(stats.thirty.cacheRead, 100)
  const raw = await readFile(path, 'utf8')
  assert.doesNotMatch(raw, /DO NOT STORE|private-session|content|arguments/)
  const restored = createArchive(options, { now: () => now }); await restored.ready
  restored.record('private-session', event(1, 1)); await restored.flush()
  assert.equal(restored.insights().thirty.calls, 2)
})
test('archive max zero and positive bounds are real storage caps', async (t) => {
  const path = await temporary(t)
  const store = createArchive({ archiveEnabled: true, archivePath: path, maxArchiveNodes: 2 }, { now: () => now })
  await store.ready
  for (let i = 1; i <= 5; i++) store.record('s', event(i))
  await store.flush()
  assert.equal(store.insights().records, 2)
  const zero = createArchive({ archiveEnabled: true, archivePath: path, maxArchiveNodes: 0 }, { now: () => now })
  await zero.ready; zero.record('s', event(6)); await zero.flush()
  assert.equal(zero.insights().records, 0)
})
test('corrupt archive is reported and preserved rather than silently overwritten', async (t) => {
  const path = await temporary(t); await writeFile(path, '{broken')
  const store = createArchive({ archiveEnabled: true, archivePath: path }, { now: () => now })
  await store.ready; store.record('s', event(1)); await store.flush()
  assert.ok(store.insights().error)
  assert.equal(await readFile(path, 'utf8'), '{broken')
})
test('missing explicit archive path is visible and does not write into the workspace', async () => {
  const store = createArchive({ archiveEnabled: true })
  await store.ready; await store.flush()
  assert.ok(store.insights().error)
})
test('concurrent archive instances merge both final events before flush resolves', async t => {
  const path = await temporary(t)
  const options = { archiveEnabled: true, archivePath: path }
  const a = createArchive(options, { now: () => now }); const b = createArchive(options, { now: () => now })
  await Promise.all([a.ready, b.ready]); a.record('a', event(1)); b.record('b', event(1))
  await Promise.all([a.flush(), b.flush()])
  assert.equal(JSON.parse(await readFile(path, 'utf8')).records.length, 2)
  assert.equal(a.insights().error, null); assert.equal(b.insights().error, null)
})
test('concurrent attempts preserve abandoned locks and report explicit recovery errors', async t => {
  const path = await temporary(t)
  const original = JSON.stringify({ pid: 2147483647, token: 'abandoned' })
  await writeFile(path + '.lock', original)
  const options = { archiveEnabled: true, archivePath: path }
  const stores = [createArchive(options, { now: () => now }), createArchive(options, { now: () => now })]
  await Promise.all(stores.map(s => s.ready))
  stores.forEach((s, i) => s.record(String(i), event(1)))
  await Promise.all(stores.map(s => s.flush()))
  assert.equal(await readFile(path + '.lock', 'utf8'), original)
  await assert.rejects(readFile(path), { code: 'ENOENT' })
  for (const store of stores) assert.match(store.insights().error, /abandoned|ARCHIVE_ABANDONED/)
})
test('live writer timeout preserves its lock without creating an archive', async t => {
  const path = await temporary(t)
  const original = JSON.stringify({ pid: process.pid, token: 'live-owner' })
  await writeFile(path + '.lock', original)
  const store = createArchive({ archiveEnabled: true, archivePath: path }, { now: () => now })
  await store.ready; store.record('s', event(1)); await store.flush()
  assert.match(store.insights().error, /busy|ARCHIVE_BUSY/)
  assert.equal(await readFile(path + '.lock', 'utf8'), original)
  await assert.rejects(readFile(path), { code: 'ENOENT' })
})
test('optional prompts register only nonblank managed literal sections at host orders', () => {
  const sections = []
  const ctx = { inject: (keys, fn) => fn({ systemPrompt: { getSectionOrder: (key) => key, section: (value) => sections.push(value) } }) }
  registerPrompts(ctx, normalizeConfig({ promptPrefix: 'prefix {{literal}}', promptSuffix: 'suffix' }))
  assert.equal(sections.length, 2)
  assert.equal(sections[0].interpolate, false)
  assert.equal(sections[0].text(), 'prefix {{literal}}')
  assert.equal(sections[0].order, 'DEPLOYMENT_PERSONA_PREFIX')
  assert.equal(sections[1].order, 'DEPLOYMENT_PERSONA_SUFFIX')
  registerPrompts(ctx, normalizeConfig({ promptPrefix: '  ' }))
  assert.equal(sections.length, 2)
})
