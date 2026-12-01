// The web half: the two engine routes and the client module the stock Web UI
// loads. No browser here — the client is driven inside a vm with a fake module
// loader, so the registration contract itself is what gets asserted.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import vm from 'node:vm'

import { ROUTE_BASE, SWITCHES, applyWebPanel, sameOrigin } from '../lib/web-panel.js'

/** A fake cordis context that records what the plugin registers. */
function fakeCtx(routes) {
  return {
    inject(names, callback) {
      assert.deepEqual(names, ['webServer'])
      callback({
        webServer: {
          register(route) {
            routes.push(route)
            return () => routes.splice(routes.indexOf(route), 1)
          },
        },
      })
    },
  }
}

/** Minimal req/res pair. */
function exchange(url, headers = {}) {
  const req = { url, socket: { remoteAddress: '127.0.0.1' }, headers: { 'sec-fetch-site': 'same-origin', ...headers } }
  const res = {
    code: 0,
    headers: {},
    body: '',
    writeHead(code, extra) {
      this.code = code
      this.headers = extra
    },
    end(body) {
      this.body = body
    },
  }
  return { req, res }
}

const HOST = {
  data: (scope) => ({ session: scope.sessionId ?? null, usage: { percent: '63%' } }),
  ui: { granularity: 'turn', trendMode: 'total', toolSort: 'count', fileSort: 'count' },
  sessions: () => [{ id: 's-1', tokens: 632000, fraction: 0.632 }],
}

function wire(host = HOST) {
  const routes = []
  applyWebPanel(fakeCtx(routes), host)
  const byPath = Object.fromEntries(routes.map((route) => [route.path, route]))
  return { routes, byPath }
}

test('registers two exact routes under the plugin prefix', () => {
  const { routes, byPath } = wire()
  assert.equal(routes.length, 2)
  assert.deepEqual(Object.keys(byPath).sort(), [`${ROUTE_BASE}/data`, `${ROUTE_BASE}/sessions`])
  for (const route of routes) assert.equal(route.kind, 'exact')
})

test('same-origin fence needs loopback plus a same-origin or Origin header', () => {
  assert.equal(sameOrigin({ socket: { remoteAddress: '127.0.0.1' }, headers: { 'sec-fetch-site': 'same-origin' } }), true)
  assert.equal(sameOrigin({ socket: { remoteAddress: '::1' }, headers: { host: '127.0.0.1:6993', origin: 'http://127.0.0.1:6993' } }), true)
  assert.equal(sameOrigin({ socket: { remoteAddress: '10.0.0.7' }, headers: { 'sec-fetch-site': 'same-origin' } }), false)
  assert.equal(sameOrigin({ socket: { remoteAddress: '127.0.0.1' }, headers: {} }), false)
  assert.equal(sameOrigin(undefined), false)
})

test('data route answers with the session snapshot and the live list', () => {
  const { byPath } = wire()
  const { req, res } = exchange(`${ROUTE_BASE}/data?session=s-1`)
  byPath[`${ROUTE_BASE}/data`].handler(req, res)
  assert.equal(res.code, 200)
  assert.match(res.headers['content-type'], /application\/json/)
  const body = JSON.parse(res.body)
  assert.equal(body.session, 's-1')
  assert.equal(body.data.session, 's-1')
  assert.deepEqual(body.sessions, [{ id: 's-1', tokens: 632000, fraction: 0.632 }])
})

test('data route without a session says so instead of inventing one', () => {
  const { byPath } = wire()
  const { req, res } = exchange(`${ROUTE_BASE}/data`)
  byPath[`${ROUTE_BASE}/data`].handler(req, res)
  const body = JSON.parse(res.body)
  assert.equal(body.session, null)
  assert.equal(body.data.session, null)
})

test('both routes refuse a foreign caller', () => {
  const { routes } = wire()
  for (const route of routes) {
    const { req, res } = exchange(route.path, { 'sec-fetch-site': 'cross-site', origin: 'https://evil.example', socket: { remoteAddress: '10.1.2.3' } })
    req.socket = { remoteAddress: '10.1.2.3' }
    route.handler(req, res)
    assert.equal(res.code, 403)
    assert.deepEqual(JSON.parse(res.body), { error: 'forbidden origin' })
  }
})

test('a switch accepts only a value the panel offers', () => {
  const host = { ...HOST, ui: { ...HOST.ui } }
  const { byPath } = wire(host)
  const route = byPath[`${ROUTE_BASE}/data`]
  route.handler(...Object.values(exchange(`${ROUTE_BASE}/data?session=s-1&granularity=step&toolSort=evil`)))
  assert.equal(host.ui.granularity, 'turn', 'Web query cannot mutate native preferences')
  assert.equal(host.ui.toolSort, 'count')
  assert.deepEqual(Object.keys(SWITCHES).sort(), ['fileSort', 'granularity', 'toolSort', 'trendMode'])
})

test('sessions route answers with the fleet list', () => {
  const { byPath } = wire()
  const { req, res } = exchange(`${ROUTE_BASE}/sessions`)
  byPath[`${ROUTE_BASE}/sessions`].handler(req, res)
  assert.deepEqual(JSON.parse(res.body).sessions, [{ id: 's-1', tokens: 632000, fraction: 0.632 }])
})

/** Load the browser module in a sandbox and hand back what it registered. */
async function loadClient(lang = 'zh-CN') {
  const source = await readFile(new URL('../web/client.js', import.meta.url), 'utf8')
  const registrations = []
  const React = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: () => {},
    useRef: (value) => ({ current: value }),
    useCallback: (fn) => fn,
  }
  const sandbox = {
    console,
    URL,
    fetch: async () => {
      throw new Error('no network in this test')
    },
    encodeURIComponent,
    setTimeout,
    navigator: { language: lang },
    document: { documentElement: { getAttribute: () => lang } },
    window: { location: { href: 'http://127.0.0.1:6993/' } },
  }
  sandbox.window.__ModuleLoader__ = {
    load({ id, factory }) {
      assert.equal(id, 'DSHgo-context-panel')
      const mod = factory((specifier) => {
        assert.equal(specifier, 'react')
        return React
      })
      const ctx = {
        slots: {
          register(entry, component) {
            registrations.push({ entry, component })
            return () => {
              registrations.splice(registrations.indexOf(entry), 1)
            }
          },
        },
      }
      mod.apply(ctx)
      sandbox.__module = mod
    },
  }
  vm.createContext(sandbox)
  vm.runInContext(source, sandbox)
  return { registrations, module: sandbox.__module }
}

test('client registers the panel body and its sidebar row under one id', async () => {
  const { registrations } = await loadClient()
  assert.equal(registrations.length, 2)
  const body = registrations.find((r) => r.entry.name === 'main')
  const row = registrations.find((r) => r.entry.name === 'sidebar.panellist')
  assert.ok(body !== undefined)
  assert.ok(row !== undefined)
  assert.equal(body.entry.key, 'DSHgo-context-panel')
  assert.equal(row.entry.id, 'DSHgo-context-panel')
  assert.equal(typeof row.entry.order, 'number')
  assert.equal(typeof body.component, 'function')
  assert.equal(typeof row.component, 'function')
})

test('the sidebar row names itself in the page language', async () => {
  const zh = await loadClient('zh-CN')
  const en = await loadClient('en-US')
  const zhRow = zh.registrations.find((r) => r.entry.name === 'sidebar.panellist').entry
  const enRow = en.registrations.find((r) => r.entry.name === 'sidebar.panellist').entry
  assert.equal(zhRow.label(), 'Go 上下文')
  assert.equal(enRow.label(), 'Go Context')
})

test('the client talks to this plugin own route only', async () => {
  const source = await readFile(new URL('../web/client.js', import.meta.url), 'utf8')
  assert.match(source, /\/api\/DSHgo-context-panel/)
  assert.match(source, /var url = ROUTE \+ '\/data'/)
  assert.doesNotMatch(source, /example|mock|sample data/i)
})
