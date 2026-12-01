import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { createTestHost } from '../../dsh-Go/sdk/plugin-kit/lib/testing.js'
import { apply } from '../lib/index.js'
const dir = fileURLToPath(new URL('..', import.meta.url))
test('zero maxNodes skips reading session events entirely', () => {
  let reads = 0
  const session = { id: 's', snapshotEvents: () => { reads++; return [] } }
  const h = createTestHost({ dir, services: { sessions: { get: () => session } } })
  apply(h.ctx, { maxNodes: 0 })
  const feed = h.subscribe('context', { sessionId: 's' })
  assert.equal(reads, 0)
  feed.stop()
})
test('independent zero display limits hide steps, feed and file entries', async () => {
  const events = Array.from({ length: 3 }, (_, i) => ({ type: 'assistant/message', seq: i + 1, data: { turn: i + 1, step: 1, usage: { inputTokens: 30, outputTokens: 2 }, content: [{ type: 'tool-call', id: 'c' + i, name: 'read', arguments: { path: 'x' + i } }] } }))
  const session = { id: 's', snapshotEvents: () => events }
  const h = createTestHost({ dir, services: { sessions: { get: () => session } } })
  apply(h.ctx, { maxRequestSteps: 0, maxEvents: 0, maxFileOps: 0 })
  const feed = h.subscribe('context', { sessionId: 's' })
  await h.invoke('context', { surface: 'panel', action: 'trend-granularity', scope: { sessionId: 's' }, value: 'step' })
  assert.equal(feed.data.tabs.trend.labels.length, 0)
  assert.equal(feed.data.tabs.events.itemsZh.length, 0)
  assert.equal(feed.data.tabs.files.itemsZh.length, 0)
  assert.equal(feed.data.turns.labels.length, 3)
  feed.stop()
})
