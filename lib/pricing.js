// Billing estimates from published list prices. Pure functions, no I/O: the
// archive only stores token counters, so a missing price row must stay visible
// as "unpriced" instead of becoming a made-up number.
import { PRICES, PRICE_SOURCE } from './prices.js'

const BOUNDARY = new Set(['-', '.', '/', ':', '_', ' ', '+'])
const FIELDS = ['cacheHit', 'cacheMiss', 'output']

/**
 * DeepSeek publishes peak pricing for UTC 01:00-04:00 and 06:00-10:00 on
 * weekdays. Chinese public holidays are excluded by the vendor but cannot be
 * tracked here, so the estimate may charge peak rates on a holiday.
 * @param {number} at epoch milliseconds
 * @returns {boolean}
 */
export function isPeak(at = Date.now()) {
  const date = new Date(at)
  const day = date.getUTCDay()
  if (day === 0 || day === 6) return false
  const hour = date.getUTCHours()
  return (hour >= 1 && hour < 4) || (hour >= 6 && hour < 10)
}

/**
 * Longest prefix match that ends on a model-id boundary, so `gpt-4.1` never
 * swallows `gpt-4.1-mini-x` unless that row exists on its own.
 * @param {string | null | undefined} model
 * @param {ReadonlyArray<object>} prices
 * @returns {object | null}
 */
export function findPrice(model, prices = PRICES) {
  const id = typeof model === 'string' ? model.trim().toLowerCase() : ''
  if (!id) return null
  let best = null
  for (const entry of prices) {
    const key = typeof entry?.key === 'string' ? entry.key.trim().toLowerCase() : ''
    if (!key || !id.startsWith(key)) continue
    const next = id.charAt(key.length)
    if (next && !BOUNDARY.has(next)) continue
    if (!best || key.length > best.key.trim().length) best = entry
  }
  return best
}

const pick = (value, peak) => {
  if (Array.isArray(value)) {
    const candidate = Number.isFinite(value[peak ? 1 : 0]) ? value[peak ? 1 : 0] : value[0]
    return Number.isFinite(candidate) ? candidate : 0
  }
  return Number.isFinite(value) ? value : 0
}

/** Flatten a row's scalar-or-pair prices for one billing window. */
export function resolvePrice(entry, peak) {
  return { cacheHit: pick(entry?.cacheHit, peak), cacheMiss: pick(entry?.cacheMiss, peak), output: pick(entry?.output, peak) }
}

function counters(usage) {
  const read = (key) => (Number.isFinite(usage?.[key]) && usage[key] >= 0 ? usage[key] : null)
  const input = read('input')
  const output = read('output')
  const cacheRead = read('cacheRead') ?? 0
  return input === null || output === null ? null : { input, output, cacheRead: Math.min(cacheRead, input) }
}

/**
 * @param {{ input: number, output: number, cacheRead?: number }} usage token counters
 * @param {string | null | undefined} model model id reported by the host
 * @param {{ prices?: ReadonlyArray<object>, at?: number, peakMode?: 'auto'|'peak'|'offpeak', currency?: string }} [options]
 * @returns {{ model: string | null, matched: string | null, vendor: string | null, currency: string, peak: boolean, cost: number | null, priced: boolean }}
 */
export function estimateCost(usage, model, options = {}) {
  const prices = options.prices ?? PRICES
  const currency = options.currency ?? PRICE_SOURCE.currency
  const base = { model: typeof model === 'string' ? model : null, matched: null, vendor: null, currency, peak: false, cost: null, priced: false }
  const counts = counters(usage)
  const entry = findPrice(model, prices)
  if (!counts || !entry) return base
  const peak = options.peakMode === 'peak' ? true : options.peakMode === 'offpeak' ? false : isPeak(options.at ?? Date.now())
  const price = resolvePrice(entry, peak)
  const cacheHit = Math.min(counts.cacheRead, counts.input)
  const cacheMiss = Math.max(0, counts.input - cacheHit)
  const cost = (cacheHit * price.cacheHit + cacheMiss * price.cacheMiss + counts.output * price.output) / 1e6
  return { model: base.model, matched: entry.key, vendor: entry.vendor ?? null, currency, peak, cost, priced: true }
}

/** Overlay user-configured rows on the shipped table; only labelled fields win. */
export function mergePrices(overrides = {}, prices = PRICES) {
  const rows = prices.map((row) => ({ ...row }))
  for (const [rawKey, value] of Object.entries(overrides ?? {})) {
    const key = String(rawKey).trim()
    if (!key || !value || typeof value !== 'object') continue
    const patch = {}
    for (const field of FIELDS) {
      const candidate = value[field]
      if (Number.isFinite(candidate) && candidate >= 0) patch[field] = candidate
      else if (Array.isArray(candidate) && candidate.length === 2 && candidate.every((n) => Number.isFinite(n) && n >= 0)) patch[field] = [candidate[0], candidate[1]]
    }
    if (Object.keys(patch).length === 0) continue
    const at = rows.findIndex((row) => String(row.key ?? '').toLowerCase() === key.toLowerCase())
    if (at >= 0) rows[at] = { ...rows[at], ...patch, source: 'override' }
    else rows.push({ key, vendor: 'Custom', label: key, cacheHit: 0, cacheMiss: 0, output: 0, ...patch, source: 'override', context: null })
  }
  return Object.freeze(rows.map((row) => Object.freeze(row)))
}
