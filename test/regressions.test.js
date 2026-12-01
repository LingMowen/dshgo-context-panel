import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { createTestHost } from '../../dsh-Go/sdk/plugin-kit/lib/testing.js'
import { apply } from '../lib/index.js'
import { compact, recentTurns, readPressure, toolCalls, fileActivity, usagePoints, foldPoints, trackCompaction } from '../lib/collect.js'
import { sameOrigin, applyWebPanel } from '../lib/web-panel.js'

const session = (id, events = []) => ({ id, snapshotEvents: () => events, requestContext: () => ({ contextWindow: 1000 }) })
const message = (turn, input = 100, step = 1) => ({ type: 'assistant/message', seq: turn * 10, time: Date.now(), data: { turn, step, usage: { inputTokens: input, outputTokens: 5 } } })
const dir = fileURLToPath(new URL('..', import.meta.url))

test('formatting preserves significant integer zeroes and removes fractional zeroes', () => {
  assert.deepEqual([1000, 1000000, 10000000, 100000000].map(compact), ['1k', '1M', '10M', '100M'])
})
test('zero retained turns means none, never the entire log', () => {
  assert.deepEqual(recentTurns(session('s', [message(1)]), 0), [])
})
test('an invalid projection is unknown and may fall back to tokenMeter', () => {
  const ctx = { get: (name) => name === 'sessionProjections' ? { snapshot: () => ({ contextPressure: {} }) } : undefined }
  assert.equal(readPressure(ctx, session('s')), null)
})
test('aliased tool blocks count once per call id and actual newlines are counted', () => {
  const blocks = [{ type: 'tool-call', id: 'c1', name: 'write', arguments: { file_path: 'a.txt', content: 'one\ntwo\nthree' } }]
  const s = session('s', [{ type: 'assistant/message', data: { content: blocks, blocks } }])
  assert.equal(toolCalls(s)[0].count, 1)
  assert.equal(fileActivity(s)[0].lines, 3)
})
test('committed usage supersedes streamed usage for the same turn', () => {
  const s = session('s', [
    { type: 'assistant/chunk', data: { turn: 1, step: 1, chunk: { type: 'usage', usage: { inputTokens: 90, outputTokens: 4 } } } },
    message(1, 100),
  ])
  assert.equal(usagePoints(s).length, 1)
  assert.equal(usagePoints(s)[0].input, 100)
})
test('empty usage stays absent; explicit reported zero is valid and interruption is partial', () => {
  assert.deepEqual(usagePoints(session('s', [{ type: 'assistant/message', data: { usage: {} } }])), [])
  assert.deepEqual(recentTurns(session('s', [{ type: 'assistant/message', data: { usage: {} } }])), [])
  const rows = usagePoints(session('s', [{ type: 'assistant/message', data: { interrupted: true, usage: { reported: { inputTokens: 0, outputTokens: 0 } } } }]))
  assert.equal(rows.length, 1)
  assert.equal(rows[0].input, 0)
  assert.equal(rows[0].committed, false)
  const pressure = readPressure({ get: name => name === 'sessionProjections' ? { snapshot: () => ({ contextPressure: { pressureTokens: 50 }, contextBreakdown: { systemTokens: 20 } }) } : undefined }, session('s'))
  assert.equal(pressure.tools, null)
  assert.equal(pressure.message, null)
})
test('a settled step never erases a different active step in the same turn', () => {
  const rows = usagePoints(session('s', [message(1, 10, 1), { type: 'assistant/chunk', data: { turn: 1, step: 2, chunk: { type: 'usage', usage: { inputTokens: 20, outputTokens: 2 } } } }]))
  assert.equal(rows.length, 2)
  assert.deepEqual(rows.map(r => r.step), [1, 2])
})
test('step one in different turns is two points, missing turns stay separate', () => {
  const rows = foldPoints([{ turn: 1, step: 1, input: 10, output: 1, cacheRead: 0 }, { turn: 2, step: 1, input: 20, output: 2, cacheRead: 0 }], 'step')
  assert.equal(rows.length, 2)
  assert.deepEqual(rows.map((row) => row.input), [10, 20])
  assert.equal(foldPoints([{ turn: null, input: 1 }, { turn: null, input: 2 }]).length, 2)
})
test('compaction state belongs only to the emitting session', () => {
  let listener
  const tracker = trackCompaction({ on: (_event, fn) => { listener = fn; return () => {} } })
  listener(session('a'), { type: 'compaction/start', data: { turn: 1 } })
  assert.equal(tracker.current('a').active, true)
  assert.equal(tracker.current('b').active, false)
})
test('native sort choices never change another session', async () => {
  const sessions = [session('a'), session('b')]
  const h = createTestHost({ dir, services: { sessions: { get: (id) => sessions.find((s) => s.id === id) } } })
  apply(h.ctx)
  const a = h.subscribe('context', { sessionId: 'a' })
  const b = h.subscribe('context', { sessionId: 'b' })
  await h.invoke('context', { surface: 'panel', action: 'trend-granularity', scope: { sessionId: 'a' }, value: 'step' })
  assert.equal(b.data.tabs.ui.granularity, 'turn')
  a.stop(); b.stop()
})
test('configured retained-turn and event bounds affect the emitted data', () => {
  const s = session('s', Array.from({ length: 10 }, (_, i) => message(i + 1)))
  const h = createTestHost({ dir, services: { sessions: { get: () => s } } })
  apply(h.ctx, { maxNodes: 4, maxKeptTurns: 2 })
  const feed = h.subscribe('context', { sessionId: 's' })
  assert.equal(feed.data.turns.labels.length, 2)
  assert.ok(feed.data.tabs.events.itemsZh.length <= 4)
  feed.stop()
})
test('foreign Origin on loopback is rejected even with forged same-origin metadata', () => {
  assert.equal(sameOrigin({ socket: { remoteAddress: '127.0.0.1' }, headers: { host: '127.0.0.1:6993', origin: 'https://evil.example', 'sec-fetch-site': 'same-origin' } }), false)
})
test('Web preference query is request-local and cannot mutate native defaults', () => {
  const routes = []; const scopes = []
  const ui = { granularity: 'turn' }
  applyWebPanel({ inject: (_names, fn) => fn({ webServer: { register: (r) => { routes.push(r); return () => {} } } }) }, { ui, data: (scope) => { scopes.push(scope); return {} }, sessions: () => [] })
  const req = { url: '/?granularity=step', socket: { remoteAddress: '127.0.0.1' }, headers: { 'sec-fetch-site': 'same-origin' } }
  routes[0].handler(req, { writeHead() {}, end() {} })
  assert.equal(ui.granularity, 'turn')
  assert.equal(scopes[0].ui.granularity, 'step')
})
