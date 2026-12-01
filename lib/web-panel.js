// Read-only routes. Preferences belong to the request, never to the host profile.
export const ROUTE_BASE = '/api/DSHgo-context-panel'
export const SWITCHES = Object.freeze({ granularity: ['turn', 'step'], trendMode: ['total', 'delta'], toolSort: ['size', 'count', 'name'], fileSort: ['count', 'lines', 'latest'] })
const LOCAL = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])
export function sameOrigin(req) {
  if (!LOCAL.has(req?.socket?.remoteAddress)) return false
  const site = req?.headers?.['sec-fetch-site']
  if (site && site !== 'same-origin') return false
  const origin = req?.headers?.origin
  if (origin !== undefined) {
    try {
      const url = new URL(origin)
      const protocol = req.socket.encrypted ? 'https:' : 'http:'
      const own = new URL(`${protocol}//${req.headers.host}`)
      return url.origin === own.origin && url.href === `${url.origin}/` && !url.username && !url.password
    } catch { return false }
  }
  return site === 'same-origin'
}
export function applyWebPanel(ctx, host) {
  ctx.inject(['webServer'], (sctx) => {
    const send = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)) }
    const guard = (fn) => (req, res) => {
      if (!sameOrigin(req)) return send(res, 403, { error: 'forbidden origin' })
      if (req.method && req.method !== 'GET') return send(res, 405, { error: 'method not allowed' })
      try { fn(req, res) } catch { send(res, 500, { error: 'snapshot unavailable' }) }
    }
    const dispose = sctx.webServer.register({ kind: 'exact', path: `${ROUTE_BASE}/data`, handler: guard((req, res) => {
      const query = new URL(req.url ?? '/', 'http://127.0.0.1').searchParams
      const ui = {}
      for (const [name, allowed] of Object.entries(SWITCHES)) if (allowed.includes(query.get(name))) ui[name] = query.get(name)
      const sessionId = query.get('session') || undefined
      send(res, 200, { session: sessionId ?? null, data: host.data({ sessionId, ui }), sessions: host.sessions() })
    }) })
    const disposeList = sctx.webServer.register({ kind: 'exact', path: `${ROUTE_BASE}/sessions`, handler: guard((_req, res) => send(res, 200, { sessions: host.sessions() })) })
    return () => { dispose?.(); disposeList?.() }
  })
}
