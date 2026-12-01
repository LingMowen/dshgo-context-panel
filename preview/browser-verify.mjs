// Input for the Playwright skill run.js wrapper; not a standalone ESM entry.
const { chromium } = require('playwright');
const fs = require('node:fs/promises');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const root = process.env.DSHGO_CONTEXT_PANEL_ROOT || path.resolve(path.dirname(process.argv[2] || 'preview/browser-verify.mjs'), '..');
const stamp = new Date().toISOString().slice(0, 10).replaceAll('-', '') + '-' + Date.now();
const out = process.env.DSHGO_CONTEXT_PANEL_OUT || path.join(root, 'preview', `round-${stamp}`);
await fs.mkdir(out, { recursive: true });
const { contextData } = await import(pathToFileURL(path.join(root, 'lib/view.js')).href);
const source = await fs.readFile(path.join(root, 'web/client.js'), 'utf8');
const react = await (await fetch('https://unpkg.com/react@18.3.1/umd/react.development.js')).text();
const dom = await (await fetch('https://unpkg.com/react-dom@18.3.1/umd/react-dom.development.js')).text();
const sessions = [{ id: 'session-a' }, { id: 'session-b' }];
function data(url) {
  return contextData({ hasSession: !!url.searchParams.get('session'), contextWindow: 1000000,
    pressure: { pressureTokens: 632000, contextWindow: 1000000, system: 12000, tools: 38000, message: 582000 },
    model: { name: 'Example model ' + 'long '.repeat(30), provider: 'fixture', window: 1000000, requestLimit: 8192, requestLimitKind: 'output' },
    turns: Array.from({ length: 12 }, (_, i) => ({ turn: i + 1, input: 40000 + i * 40000, output: 1000 + i * 500, cacheRead: 20000 + i * 10000 })),
    tools: [{ name: 'read', count: 34 }], files: [{ path: '/workspace/' + 'long-path/'.repeat(20) + 'code.js', count: 12, lines: 30, latest: 10 }],
    events: [{ seq: 13, type: 'assistant/message', turn: 4 }], fleet: sessions.map(s => ({ id: s.id, tokens: 632000, fraction: .632 })),
    ui: { granularity: url.searchParams.get('granularity') || 'turn', trendMode: url.searchParams.get('trendMode') || 'total', toolSort: 'count', fileSort: 'count' },
    insights: {
      enabled: true,
      records: 24,
      limit: 5000,
      error: null,
      seven: { calls: 8, partial: 1, input: 120000, output: 8000, cacheRead: 40000 },
      thirty: { calls: 24, partial: 2, input: 360000, output: 24000, cacheRead: 120000 },
      cost: {
        currency: 'USD',
        peak: 'auto',
        table: 167,
        source: { official: 3, aggregate: 164, checkedAt: '2026-12-01', unit: 'per 1M tokens' },
        seven: { total: 0.00187, priced: 7, unpriced: 1 },
        thirty: {
          total: 0.00612,
          priced: 21,
          unpriced: 3,
          models: [
            { model: 'deepseek-v4-pro', calls: 9, input: 980000, output: 62000, cost: 0.001185, priced: true },
            { model: 'claude-haiku-4-5-20251001', calls: 5, input: 240000, output: 12000, cost: 0.0012, priced: true },
            { model: 'qwen-max-latest', calls: 4, input: 180000, output: 9000, cost: 0.00086, priced: true },
            { model: 'gpt-5-mini', calls: 3, input: 120000, output: 5000, cost: 0.00052, priced: true },
            { model: 'my-fleet-model', calls: 2, input: 30000, output: 2000, cost: null, priced: false },
          ],
        },
      },
    },
  });
}
const browser = await chromium.launch({ channel: 'msedge', headless: false });
const results = []; const errors = []; const requests = [];
try {
 const page = await browser.newPage();
 page.on('pageerror', e => errors.push(e.message));
 await page.route('http://context-panel.test/**', async route => {
  const url = new URL(route.request().url());
  if (url.pathname.endsWith('/data')) {
   requests.push(url.toString());
   if (url.searchParams.get('session') === 'session-a') await new Promise(r => setTimeout(r, 200));
   await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: data(url), session: url.searchParams.get('session'), sessions }) });
  } else await route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="zh"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}button:focus-visible,select:focus-visible{outline:2px solid #246cdb;outline-offset:2px}</style><div id="root"></div></html>' });
 });
 async function mount(width, lang, dark) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto('http://context-panel.test/?session=session-a');
  await page.evaluate(({lang,dark}) => { document.documentElement.lang = lang; document.body.style.background = dark ? '#171b21' : '#fff'; document.documentElement.style.setProperty('--dsh-fg', dark ? '#e6edf3' : '#1f2328'); }, {lang,dark});
  await page.addScriptTag({content: react}); await page.addScriptTag({content: dom});
  await page.evaluate(() => { window.__ModuleLoader__ = { load(def) { const plugin = def.factory(name => { if (name !== 'react') throw Error(name); return window.React; }); plugin.apply({ slots: { register(meta, component) { if (meta.name === 'main') ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(component)); return () => {}; } } }); } }; });
  await page.addScriptTag({content: source});
  await page.getByRole('tab').first().waitFor();
 }
 for (const [width, lang, dark] of [[320,'zh',false],[390,'en',true],[768,'zh',true],[1280,'en',false]]) {
  await mount(width,lang,dark);
  for (let i=0;i<7;i++) {
   await page.getByRole('tab').nth(i).click();
   const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
   if (overflow) throw Error('Horizontal document overflow: '+width+' tab '+i);
   if (i===0 || i===1 || (i===6 && width===390)) await page.screenshot({path:path.join(out, `${width}-${lang}-${dark?'dark':'light'}-${i}.png`),fullPage:true});
   results.push({width,lang,dark,tab:i,overflow});
  }
  await page.getByRole('tab').first().focus(); await page.keyboard.press('ArrowRight');
  if (await page.getByRole('tab').nth(1).getAttribute('aria-selected') !== 'true') throw Error('Keyboard tab navigation failed');
 }
 await mount(390,'en',false);
 await page.getByRole('combobox').selectOption('session-b');
 await page.getByRole('combobox').selectOption('session-a');
 await page.getByRole('combobox').selectOption('session-b');
 await page.waitForTimeout(400);
 if (await page.getByRole('combobox').inputValue() !== 'session-b') throw Error('Stale response changed selected session');
 await page.getByRole('tab',{name:'Trend',exact:true}).click();
 await page.getByRole('button',{name:'Step',exact:true}).click(); await page.waitForTimeout(80);
 await page.getByRole('button',{name:'Delta',exact:true}).click(); await page.waitForTimeout(80);
 await page.getByRole('button',{name:'Refresh',exact:true}).click(); await page.waitForTimeout(80);
 if (!requests.at(-1).includes('granularity=step') || !requests.at(-1).includes('trendMode=delta')) throw Error('Refresh lost preferences');
 await page.getByRole('combobox').selectOption(''); await page.waitForTimeout(80);
 if (await page.getByRole('combobox').inputValue() !== '') throw Error('All-session selection failed');
 if (errors.length) throw Error(JSON.stringify(errors));
 await fs.writeFile(path.join(out,'web-verification.json'),JSON.stringify({source:'Actual web/client.js in Chromium; fixture data from contextData; not a live-host or physical-device test',checks:results,staleResponse:true,preferences:true,keyboard:true,errors},null,2));
 console.log(JSON.stringify({checks:results.length,staleResponse:true,preferences:true,keyboard:true,errors,screenshots:out}));
} finally { await browser.close(); }
