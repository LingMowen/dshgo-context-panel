// One source of truth for plugin display/storage bounds. Never changes engine history.
export const DEFAULTS = Object.freeze({
  maxNodes: 2000,
  maxKeptTurns: 12,
  maxRequestSteps: 12,
  maxEvents: 20,
  maxFileOps: 12,
  maxArchiveNodes: 5000,
  maxCommandChars: 160,
  maxSessions: 128,
  archiveEnabled: false,
  archivePath: '',
  promptPrefix: '',
  promptSuffix: '',
  pricingPeak: 'auto',
  pricingCurrency: 'USD',
  pricingModels: Object.freeze({}),
})
const LIMITS = { maxNodes: [0, 20000], maxKeptTurns: [0, 60], maxRequestSteps: [0, 60], maxEvents: [0, 20], maxFileOps: [0, 12], maxArchiveNodes: [0, 20000], maxCommandChars: [16, 240], maxSessions: [1, 256] }
export function normalizeConfig(options = {}) {
  const config = { ...DEFAULTS }
  for (const [key, [min, max]] of Object.entries(LIMITS)) {
    const value = options?.[key]
    if (typeof value === 'number' && Number.isFinite(value)) config[key] = Math.max(min, Math.min(max, Math.floor(value)))
  }
  config.archiveEnabled = options?.archiveEnabled === true
  for (const key of ['archivePath', 'promptPrefix', 'promptSuffix']) {
    if (typeof options?.[key] === 'string') config[key] = options[key]
  }
  if (['auto', 'peak', 'offpeak'].includes(options?.pricingPeak)) config.pricingPeak = options.pricingPeak
  if (typeof options?.pricingCurrency === 'string' && /^[A-Z]{3}$/.test(options.pricingCurrency)) config.pricingCurrency = options.pricingCurrency
  config.pricingModels = normalizePricingModels(options?.pricingModels)
  return Object.freeze(config)
}

/**
 * Keep only well-shaped price overrides: `{ '<model-prefix>': { cacheHit, cacheMiss, output } }`
 * where each field is a non-negative number or a [offPeak, peak] pair. Anything
 * else is dropped rather than turned into a wrong price.
 */
export function normalizePricingModels(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return Object.freeze({})
  const rows = {}
  for (const [rawKey, row] of Object.entries(value).slice(0, 200)) {
    const key = String(rawKey).trim()
    if (!key || key.length > 120 || !row || typeof row !== 'object' || Array.isArray(row)) continue
    const patch = {}
    for (const field of ['cacheHit', 'cacheMiss', 'output']) {
      const candidate = row[field]
      if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate >= 0) patch[field] = candidate
      else if (Array.isArray(candidate) && candidate.length === 2 && candidate.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0)) patch[field] = [candidate[0], candidate[1]]
    }
    if (Object.keys(patch).length > 0) rows[key] = Object.freeze(patch)
  }
  return Object.freeze(rows)
}
export function tail(rows, n) { return n <= 0 ? [] : rows.slice(-n) }
export function clip(value, limit) {
  const chars = Array.from(String(value ?? ''))
  return chars.length <= limit ? chars.join('') : chars.slice(0, limit - 1).join('') + '…'
}
// Bounded insertion-order map; reading refreshes the entry's lease.
export function remember(map, key, create, max = DEFAULTS.maxSessions) {
  const value = map.has(key) ? map.get(key) : create()
  map.delete(key); map.set(key, value)
  while (map.size > max) map.delete(map.keys().next().value)
  return value
}
