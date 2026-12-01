import assert from 'node:assert/strict'
import test from 'node:test'
import { createSessionEvents } from '../lib/session-events.js'

const tick = () => new Promise((resolve) => setImmediate(resolve))

function fakeStore(pages = {}) {
  const opened = []
  const closed = []
  return {
    opened,
    closed,
    open(id) {
      opened.push(id)
      return Promise.resolve({
        read: (offset) => Promise.resolve({ events: (pages[id] ?? []).slice(offset ?? 0) }),
        close: () => {
          closed.push(id)
          return Promise.resolve()
        },
      })
    },
  }
}

test('no persistence service: empty list, session still tracked', () => {
  const source = createSessionEvents({}, { maxNodes: 10 })
  assert.deepEqual(source.eventsFor('s1'), [])
  assert.equal(source.stats().sessions, 1)
  source.dispose()
})

test('cold session is read from persistence and announced', async () => {
  const store = fakeStore({ s1: [{ seq: 1 }, { seq: 2 }] })
  const source = createSessionEvents({ get: (name) => (name === 'sessionPersistence' ? store : undefined) }, { maxNodes: 10 })
  let announced = 0
  source.onChange(() => { announced += 1 })

  assert.deepEqual(source.eventsFor('s1'), [], 'first read is still in flight')
  await tick()
  await tick()

  assert.deepEqual(source.eventsFor('s1').map((event) => event.seq), [1, 2])
  assert.equal(announced, 1, 'one announcement after the cold read')
  assert.deepEqual(store.closed, ['s1'], 'reader is always closed')
  source.dispose()
})

test('two sessions are read independently and merge live events', async () => {
  const store = fakeStore({ s1: [{ seq: 1 }], s2: [{ seq: 7 }] })
  const source = createSessionEvents({ get: () => store }, { maxNodes: 10 })
  source.eventsFor('s1')
  source.eventsFor('s2')
  await tick()
  await tick()

  assert.deepEqual(source.eventsFor('s1').map((event) => event.seq), [1])
  assert.deepEqual(source.eventsFor('s2').map((event) => event.seq), [7])

  // A live event that arrived while the file was being read is not duplicated.
  source.push('s1', { seq: 2 })
  assert.deepEqual(source.eventsFor('s1').map((event) => event.seq), [1, 2])
  source.dispose()
})

test('events are trimmed to the configured bound', () => {
  const source = createSessionEvents({}, { maxNodes: 1 })
  for (let seq = 1; seq <= 250; seq += 1) source.push('s1', { seq })
  const events = source.eventsFor('s1')
  assert.equal(events.length, 200)
  assert.equal(events[0].seq, 51)
  assert.equal(events.at(-1).seq, 250)
  source.dispose()
})

test('least recently used session is evicted beyond maxSessions', () => {
  const source = createSessionEvents({}, { maxNodes: 4, maxSessions: 2 })
  source.push('a', { seq: 1 })
  source.push('b', { seq: 1 })
  assert.equal(source.stats().sessions, 2)
  source.eventsFor('c')
  assert.equal(source.stats().sessions, 2, 'bound is honoured')
  assert.deepEqual(source.eventsFor('a'), [], 'oldest session was dropped')
  source.dispose()
})

test('a session accessor wins over the cache and dispose stops collection', () => {
  const source = createSessionEvents({}, { maxNodes: 4 })
  const session = { id: 's1', snapshotEvents: () => [{ seq: 9 }] }
  assert.deepEqual(source.eventsFor(session).map((event) => event.seq), [9])

  source.push('s1', { seq: 1 })
  assert.deepEqual(source.eventsFor('s1').map((event) => event.seq), [1])
  source.dispose()
  assert.deepEqual(source.eventsFor('s1'), [])
  assert.equal(source.stats().sessions, 0)
})
