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
  return Object.freeze(config)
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
