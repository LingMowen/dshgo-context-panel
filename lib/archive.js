// Opt-in local numeric summaries. Atomic writes, bounded reads, no conversation text.
import { open, mkdir, rename, unlink } from 'node:fs/promises'
import { dirname, isAbsolute } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { normalizeConfig } from './config.js'
import { usagePoints } from './collect.js'
import { acquireArchiveLock } from './archive-lock.js'
const DAY = 86400000
const MAX_BYTES = 8 * 1024 * 1024
const hash = (text) => createHash('sha256').update(text).digest('hex')
const numeric = (n) => Number.isSafeInteger(n) && n >= 0
function valid(row) {
  return row && /^[a-f0-9]{64}$/.test(row.key) && /^[a-f0-9]{64}$/.test(row.session) && Number.isSafeInteger(row.at) && row.at > 0 && ['input', 'output', 'cacheRead'].every((k) => numeric(row[k])) && typeof row.committed === 'boolean'
}
async function load(path) {
  let file
  try {
    file = await open(path, 'r')
    const buffer = Buffer.alloc(MAX_BYTES + 1)
    let bytes = 0
    while (bytes < buffer.length) {
      const read = await file.read(buffer, bytes, buffer.length - bytes, null)
      if (read.bytesRead === 0) break
      bytes += read.bytesRead
    }
    if (bytes > MAX_BYTES) throw new Error('archive exceeds 8 MiB')
    const value = JSON.parse(buffer.toString('utf8', 0, bytes))
    if (value?.version !== 1 || !Array.isArray(value.records) || value.records.length > 20000 || !value.records.every(valid)) throw new Error('invalid archive schema')
    // Copy only allowlisted fields, even from an externally edited archive.
    return value.records.map(({ key, session, at, input, output, cacheRead, committed }) => ({ key, session, at, input, output, cacheRead, committed }))
  } catch (e) { if (e.code === 'ENOENT') return []; throw e } finally { await file?.close() }
}
export function createArchive(options = {}, { now = Date.now } = {}) {
  const config = normalizeConfig(options)
  const enabled = config.archiveEnabled
  const path = config.archivePath
  let error = null
  let fatal = false
  let dirty = false
  let revision = 0
  let records = new Map()
  let serial = Promise.resolve()
  const fail = (e, permanent = false) => { error = e?.code ?? e?.message ?? 'archive unavailable'; fatal ||= permanent }
  function prune() {
    records = new Map([...records.values()].filter((r) => r.at <= now() && r.at >= now() - 30 * DAY).sort((a, b) => b.at - a.at || a.key.localeCompare(b.key)).slice(0, config.maxArchiveNodes).map((r) => [r.key, r]))
  }
  const ready = (async () => {
    if (!enabled) return
    if (!path || !isAbsolute(path)) { fail(new Error('an absolute archivePath is required'), true); return }
    try {
      for (const row of await load(path)) if (!records.has(row.key)) records.set(row.key, row)
      prune(); dirty = true
    } catch (e) { fail(e, true) }
  })()
  function record(sessionId, event) {
    if (!enabled || fatal || typeof sessionId !== 'string' || !Number.isSafeInteger(event?.seq) || !['assistant/message', 'assistant/attempt'].includes(event.type)) return false
    const point = usagePoints({ snapshotEvents: () => [event] })[0]
    if (!point || !Number.isSafeInteger(point.at) || point.at > now() || point.at < now() - 30 * DAY) return false
    const row = { key: hash(`${sessionId}\0${event.seq}`), session: hash(sessionId), at: point.at, input: point.input, output: point.output, cacheRead: point.cacheRead, committed: point.committed }
    if (!valid(row) || records.has(row.key)) return false
    records.set(row.key, row); prune(); dirty = true; revision++
    return true
  }
  function flush() {
    serial = serial.then(async () => {
      await ready
      if (!enabled || fatal || !dirty) return
      let lock; let temp
      try {
        await mkdir(dirname(path), { recursive: true })
        // Wait for concurrent writes; active or abandoned owners are never
        // auto-reclaimed because check-then-unlink is not an atomic lease.
        lock = await acquireArchiveLock(path)
        for (const row of await load(path)) if (!records.has(row.key)) records.set(row.key, row)
        prune()
        const json = JSON.stringify({ version: 1, records: [...records.values()] })
        const writtenRevision = revision
        if (Buffer.byteLength(json) > MAX_BYTES) throw new Error('archive exceeds 8 MiB')
        temp = path + '.' + randomUUID() + '.tmp'
        const file = await open(temp, 'wx', 0o600)
        try { await file.writeFile(json); await file.sync() } finally { await file.close() }
        await rename(temp, path); temp = undefined
        dirty = revision !== writtenRevision; error = null
      } catch (e) { fail(e) } finally {
        if (temp) await unlink(temp).catch(() => {})
        if (lock) await lock()
      }
    }).catch((e) => fail(e))
    return serial
  }
  function insights() {
    prune()
    const aggregate = (days) => [...records.values()].filter((r) => r.at >= now() - days * DAY).reduce((a, r) => ({ calls: a.calls + 1, partial: a.partial + Number(!r.committed), input: a.input + r.input, output: a.output + r.output, cacheRead: a.cacheRead + r.cacheRead }), { calls: 0, partial: 0, input: 0, output: 0, cacheRead: 0 })
    return { enabled, error, records: records.size, limit: config.maxArchiveNodes, seven: aggregate(7), thirty: aggregate(30) }
  }
  return { ready, record, flush, insights }
}
