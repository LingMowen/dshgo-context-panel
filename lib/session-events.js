// Session event source. The host has no `session.snapshotEvents()`; a session's
// history comes from the persistence service and live events arrive on
// `session/event`. This module keeps that history in a small bounded cache so the
// panel can read it synchronously, and re-reads cold sessions in the background.
//
// Contract (as used by the engine and by dsh-context):
//   ctx.get('sessionPersistence').open(id, 'read') -> { read(offset) -> {events}, close(), header }
//   ctx.on('session/event', (session, event) => void)

const MIN_LIMIT = 200
const MAX_LIMIT = 20000
const DEFAULT_SESSIONS = 8

/** `{ snapshotEvents }` shim so the older collectors keep one code path. */
function shim(events) {
  return { snapshotEvents: () => events }
}

/**
 * @param {{ get?: (name: string) => unknown }} ctx
 * @param {{ maxNodes?: number, maxSessions?: number }} config
 */
export function createSessionEvents(ctx, config = {}) {
  const perSession = Math.min(MAX_LIMIT, Math.max(MIN_LIMIT, Math.trunc(Number(config.maxNodes) || 2000) * 8))
  const maxSessions = Math.min(32, Math.max(1, Math.trunc(Number(config.maxSessions) || DEFAULT_SESSIONS)))
  /** @type {Map<string, { events: object[], loading: Promise<void>|null, failed: boolean }>} */
  const cache = new Map()
  let disposed = false
  let notify = () => {}
  /** Store handed over by `ctx.inject(['sessionPersistence'], …)`; wins over `ctx.get`. */
  let injected = null

  function onChange(fn) {
    notify = typeof fn === 'function' ? fn : () => {}
  }

  /** Bind the persistence service once the host announces it. */
  function attach(store) {
    if (store !== null && typeof store === 'object' && typeof store.open === 'function') injected = store
  }

  function persistence() {
    if (injected !== null) return injected
    let value
    try {
      value = typeof ctx?.get === 'function' ? ctx.get('sessionPersistence') : undefined
    } catch {
      value = undefined
    }
    return value !== null && typeof value === 'object' && typeof value.open === 'function' ? value : null
  }

  async function readAll(store, sessionId) {
    let reader
    try {
      reader = await store.open(sessionId, 'read')
      const page = await reader?.read?.(0)
      const events = Array.isArray(page?.events) ? page.events : []
      return events.filter((event) => event !== null && typeof event === 'object')
    } catch {
      return null
    } finally {
      try {
        await reader?.close?.()
      } catch {
        /* closing a reader is best-effort */
      }
    }
  }

  function trim(events) {
    return events.length > perSession ? events.slice(-perSession) : events
  }

  function ensure(sessionId) {
    if (disposed || typeof sessionId !== 'string' || sessionId === '' || cache.has(sessionId)) return cache.get(sessionId)
    const entry = { events: [], loading: null, failed: false }
    cache.set(sessionId, entry)
    while (cache.size > maxSessions) {
      const oldest = cache.keys().next().value
      if (oldest === undefined || oldest === sessionId) break
      cache.delete(oldest)
    }
    const store = persistence()
    if (store === null) return entry
    entry.loading = readAll(store, sessionId)
      .then((events) => {
        entry.loading = null
        if (disposed || events === null) {
          entry.failed = events === null
          return
        }
        // Live events that arrived while reading are newer than the file.
        const seen = new Set(entry.events.map((event) => event?.seq))
        const merged = events.filter((event) => !seen.has(event?.seq)).concat(entry.events)
        entry.events = trim(merged)
        notify()
      })
      .catch(() => {
        entry.loading = null
        entry.failed = true
      })
    return entry
  }

  /** Record one live event for a session; ignored once disposed. */
  function push(sessionId, event) {
    if (disposed || typeof sessionId !== 'string' || sessionId === '' || event === null || typeof event !== 'object') return
    const entry = ensure(sessionId)
    if (entry === undefined) return
    entry.events = trim(entry.events.concat(event))
  }

  /**
   * Events for a session: the host object's own accessor first (tests, older
   * bridges), then the cache. A cold session returns `[]` and fills later.
   */
  function eventsFor(sessionOrId, limit = Infinity) {
    if (limit <= 0) return []
    const session = sessionOrId !== null && typeof sessionOrId === 'object' ? sessionOrId : null
    if (typeof session?.snapshotEvents === 'function') {
      let native
      try {
        native = session.snapshotEvents()
      } catch {
        native = undefined
      }
      if (Array.isArray(native)) {
        return Number.isFinite(limit) ? native.slice(-limit) : native
      }
    }
    const sessionId = typeof sessionOrId === 'string' ? sessionOrId : session?.id ?? session?.header?.id
    if (typeof sessionId !== 'string' || sessionId === '') return []
    const entry = ensure(sessionId)
    if (entry === undefined) return []
    return Number.isFinite(limit) ? entry.events.slice(-limit) : entry.events.slice()
  }

  /** Test/diagnostic view of the cache. */
  function stats() {
    return { sessions: cache.size, perSession, maxSessions, loading: [...cache.values()].filter((entry) => entry.loading !== null).length }
  }

  function dispose() {
    disposed = true
    cache.clear()
    notify = () => {}
  }

  return { onChange, attach, push, eventsFor, stats, dispose, shim }
}
