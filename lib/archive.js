// Opt-in local numeric summaries. Atomic writes, bounded reads, no conversation text.
import { open, mkdir, rename, unlink } from 'node:fs/promises'
import { dirname, isAbsolute } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { normalizeConfig } from './config.js'
import { usagePoints } from './collect.js'
import { acquireArchiveLock } from './archive-lock.js'
import { estimateCost, mergePrices } from './pricing.js'
import { PRICE_SOURCE } from './prices.js'
const DAY = 86400000
const MAX_BYTES = 8 * 1024 * 1024
const MODEL_CHARS = 64
const hash = (text) => createHash('sha256').update(text).digest('hex')
const numeric = (n) => Number.isSafeInteger(n) && n >= 0
// Model ids are the only text kept: clipped to 64 code points, never a payload.
const modelName = (value) => {
  if (typeof value !== 'string') return undefined
  const name = [...value.trim()].slice(0, MODEL_CHARS).join('')
  return name.length > 0 ? name : undefined
}
function valid(row) {
  return row && /^[a-f0-9]{64}$/.test(row.key) && /^[a-f0-9]{64}$/.test(row.session) && Number.isSafeInteger(row.at) && row.at > 0 && ['input', 'output', 'cacheRead'].every((k) => numeric(row[k])) && typeof row.committed === 'boolean' && (row.model === undefined || (typeof row.model === 'string' && row.model.length > 0 && [...row.model].length <= MODEL_CHARS))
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
    return value.records.map(({ key, session, at, input, output, cacheRead, committed, model }) => ({ key, session, at, input, output, cacheRead, committed, ...(modelName(model) ? { model: modelName(model) } : {}) }))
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
  function record(sessionId, event, model) {
    if (!enabled || fatal || typeof sessionId !== 'string' || !Number.isSafeInteger(event?.seq) || !['assistant/message', 'assistant/attempt'].includes(event.type)) return false
    const point = usagePoints({ snapshotEvents: () => [event] })[0]
    if (!point || !Number.isSafeInteger(point.at) || point.at > now() || point.at < now() - 30 * DAY) return false
    const row = { key: hash(`${sessionId}\0${event.seq}`), session: hash(sessionId), at: point.at, input: point.input, output: point.output, cacheRead: point.cacheRead, committed: point.committed }
    const name = modelName(model)
    if (name) row.model = name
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
  const prices = mergePrices(config.pricingModels)
  function costOf(rows) {
    const byModel = new Map()
    let total = 0
    let priced = 0
    let unpriced = 0
    for (const row of rows) {
      const estimate = estimateCost({ input: row.input, output: row.output, cacheRead: row.cacheRead }, row.model, { prices, peakMode: config.pricingPeak, at: row.at, currency: config.pricingCurrency })
      const key = row.model ?? ''
      let acc = byModel.get(key)
      if (!acc) { acc = { model: row.model ?? null, vendor: estimate.vendor, calls: 0, input: 0, output: 0, cacheRead: 0, cost: 0, priced: estimate.priced }; byModel.set(key, acc) }
      acc.calls += 1
      acc.input += row.input
      acc.output += row.output
      acc.cacheRead += row.cacheRead
      if (estimate.priced) { acc.cost += estimate.cost; total += estimate.cost; priced += 1 } else unpriced += 1
    }
    const models = [...byModel.values()]
      .sort((a, b) => (Number(b.priced) - Number(a.priced)) || (b.cost - a.cost) || (b.input - a.input) || String(a.model ?? '').localeCompare(String(b.model ?? '')))
      .slice(0, 8)
      .map((row) => ({ ...row, cost: Number(row.cost.toFixed(6)) }))
    return { total: Number(total.toFixed(6)), priced, unpriced, models }
  }
  function insights() {
    prune()
    const rows = [...records.values()]
    const since = (days) => rows.filter((r) => r.at >= now() - days * DAY)
    const aggregate = (list) => list.reduce((a, r) => ({ calls: a.calls + 1, partial: a.partial + Number(!r.committed), input: a.input + r.input, output: a.output + r.output, cacheRead: a.cacheRead + r.cacheRead }), { calls: 0, partial: 0, input: 0, output: 0, cacheRead: 0 })
    const seven = since(7)
    const thirty = since(30)
    return {
      enabled, error, records: records.size, limit: config.maxArchiveNodes,
      seven: aggregate(seven), thirty: aggregate(thirty),
      cost: {
        currency: config.pricingCurrency,
        peak: config.pricingPeak,
        table: prices.length,
        source: { official: PRICE_SOURCE.official, aggregate: PRICE_SOURCE.aggregate, checkedAt: PRICE_SOURCE.checkedAt, unit: PRICE_SOURCE.unit },
        seven: costOf(seven),
        thirty: costOf(thirty),
      },
    }
  }
  return { ready, record, flush, insights }
}
