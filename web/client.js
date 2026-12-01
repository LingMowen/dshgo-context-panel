// Web client half: the "Go Context" panel for the stock DSH Web client.
//
// Classic script, no JSX, no bundler, no npm dependencies — the host's module
// loader hands us React through `require("react")`. Everything it shows comes
// from this plugin's own route (/api/DSHgo-context-panel/data), which reads the
// engine in-process; nothing here invents a number.
;(function () {
  'use strict'

  var PANEL_ID = 'DSHgo-context-panel'
  var ROUTE = '/api/DSHgo-context-panel'
  var PAGES = [
    { id: 'overview', zh: '概览', en: 'Overview' },
    { id: 'trend', zh: '趋势', en: 'Trend' },
    { id: 'tools', zh: '工具', en: 'Tools' },
    { id: 'files', zh: '文件', en: 'Files' },
    { id: 'events', zh: '事件', en: 'Events' },
    { id: 'compaction', zh: '压缩', en: 'Compaction' },
    { id: 'fleet', zh: '编队', en: 'Fleet' },
  ]

  /** The panel follows the page language the web client already set. */
  function isEnglish() {
    var lang = ''
    try {
      lang = (document.documentElement.getAttribute('lang') || navigator.language || '').toLowerCase()
    } catch (e) {
      lang = ''
    }
    return lang.indexOf('en') === 0
  }

  function t(zh, en) {
    return isEnglish() ? en : zh
  }

  /** `a.b` / `a[0]` — the same shape the native view binds. */
  function pick(data, path) {
    if (data === null || data === undefined) return undefined
    var head = ''
    var rest = path
    while (rest.length > 0) {
      var dot = rest.indexOf('.')
      var bracket = rest.indexOf('[')
      if (dot < 0 && bracket < 0) {
        head = rest
        rest = ''
      } else if (bracket >= 0 && (dot < 0 || bracket < dot)) {
        head = rest.slice(0, bracket)
        var close = rest.indexOf(']', bracket)
        var index = Number(rest.slice(bracket + 1, close))
        rest = rest.slice(close + 1)
        if (rest.charAt(0) === '.') rest = rest.slice(1)
        var viaIndex = head === '' ? data : data[head]
        data = Array.isArray(viaIndex) ? viaIndex[index] : undefined
        continue
      } else {
        head = rest.slice(0, dot)
        rest = rest.slice(dot + 1)
      }
      data = data[head]
      if (data === undefined || data === null) return undefined
    }
    return data
  }

  window.__ModuleLoader__.load({
    id: 'DSHgo-context-panel',
    factory: function (require) {
      var React = require('react')
      var h = React.createElement

      function labelZh() {
        return 'Go 上下文'
      }

      function labelEn() {
        return 'Go Context'
      }

      function Icon() {
        return h(
          'svg',
          { width: 18, height: 18, viewBox: '0 0 18 18', fill: 'none', 'aria-hidden': 'true' },
          h('circle', { cx: 9, cy: 9, r: 6.5, stroke: 'currentColor', strokeWidth: 1.6, opacity: 0.35 }),
          h('path', {
            d: 'M9 2.5a6.5 6.5 0 0 1 6.5 6.5',
            stroke: 'currentColor',
            strokeWidth: 1.6,
            strokeLinecap: 'round',
          }),
          h('circle', { cx: 9, cy: 9, r: 2, fill: 'currentColor' }),
        )
      }

      var S = {}
      S.root = { boxSizing: 'border-box', width: '100%', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 10, padding: '12px 12px 20px', font: '13px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif', maxWidth: 460, margin: '0 auto', color: 'var(--dsh-fg, #1f2328)' }
      S.head = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }
      S.brand = { display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }
      S.brandText = { fontSize: 14 }
      S.headRight = { display: 'flex', flexWrap: 'wrap', minWidth: 0, alignItems: 'center', gap: 6 }
      S.select = { minHeight: 44, minWidth: 0, maxWidth: 180, font: 'inherit', fontSize: 16, padding: '2px 4px', borderRadius: 6, border: '1px solid rgba(127,127,127,.35)', background: 'transparent', color: 'inherit' }
      S.button = { minHeight: 44, font: 'inherit', padding: '4px 10px', borderRadius: 8, border: '1px solid rgba(127,127,127,.35)', background: 'transparent', color: 'inherit', cursor: 'pointer' }
      S.tabs = { display: 'flex', flexWrap: 'nowrap', overflowX: 'auto', maxWidth: '100%', gap: 4 }
      S.tab = { minHeight: 44, flexShrink: 0, whiteSpace: 'nowrap', font: 'inherit', padding: '4px 9px', borderRadius: 999, border: '1px solid rgba(127,127,127,.28)', background: 'transparent', color: 'inherit', cursor: 'pointer' }
      S.tabOn = Object.assign({}, S.tab, { background: 'rgba(64,132,255,.14)', borderColor: 'rgba(64,132,255,.55)', fontWeight: 600 })
      S.body = { display: 'flex', flexDirection: 'column', gap: 10 }
      S.muted = { margin: 0, opacity: 0.7 }
      S.error = { margin: 0, color: '#c0392b' }
      S.foot = { margin: 0, opacity: 0.6, fontSize: 11 }
      S.card = { border: '1px solid rgba(127,127,127,.22)', borderRadius: 10, padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: 6 }
      S.cardTitle = { margin: 0, fontSize: 12, fontWeight: 600, opacity: 0.75 }
      S.grid = { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }
      S.metric = { border: '1px solid rgba(127,127,127,.18)', borderRadius: 10, padding: '7px 9px', minWidth: 0 }
      S.metricLabel = { fontSize: 11, opacity: 0.65, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }
      S.metricValue = { fontSize: 17, fontWeight: 650, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }
      S.track = { height: 6, borderRadius: 3, background: 'rgba(127,127,127,.18)', overflow: 'hidden' }
      S.fill = { height: '100%', borderRadius: 3 }
      S.rowLine = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }
      S.item = { display: 'flex', flexDirection: 'column', gap: 1, padding: '5px 0', borderBottom: '1px solid rgba(127,127,127,.12)' }
      S.itemTitle = { fontWeight: 550, overflowWrap: 'anywhere' }
      S.itemSub = { fontSize: 12, opacity: 0.75, overflowWrap: 'anywhere', whiteSpace: 'pre-line', minWidth: 0 }

      return {
        name: 'DSHgo-context-panel',
        inject: ['slots'],
        apply: function (ctx) {
          var offRow = ctx.slots.register(
            {
              name: 'sidebar.panellist',
              id: PANEL_ID,
              order: 47,
              label: function () {
                return t(labelZh(), labelEn())
              },
            },
            Icon,
          )
          var offPanel = ctx.slots.register({ name: 'main', key: PANEL_ID }, Panel)
          return function () {
            if (typeof offRow === 'function') offRow()
            if (typeof offPanel === 'function') offPanel()
          }
        },
      }

      function Panel(props) {
        var st = React.useState(function () {
          return { page: 0, status: 'loading', payload: null, error: null, session: null }
        })
        var state = st[0]
        var setState = st[1]
        var alive = React.useRef(true)
        var request = React.useRef(0)
        var choices = React.useRef(new Map())

        var load = React.useCallback(
          function (session, extra) {
            var ticket = ++request.current
            var key = session || ''
            var prefs = Object.assign({}, choices.current.get(key) || {}, extra || {})
            choices.current.delete(key)
            choices.current.set(key, prefs)
            if (choices.current.size > 32) choices.current.delete(choices.current.keys().next().value)
            extra = prefs
            var query = []
            if (typeof session === 'string' && session !== '') query.push('session=' + encodeURIComponent(session))
            if (extra) {
              for (var key in extra) {
                if (Object.prototype.hasOwnProperty.call(extra, key)) {
                  query.push(encodeURIComponent(key) + '=' + encodeURIComponent(extra[key]))
                }
              }
            }
            var url = ROUTE + '/data' + (query.length > 0 ? '?' + query.join('&') : '')
            setState(function (prev) {
              return Object.assign({}, prev, { status: 'loading' })
            })
            fetch(url, { credentials: 'same-origin', headers: { accept: 'application/json' } })
              .then(function (res) {
                if (!res.ok) throw new Error('HTTP ' + res.status)
                return res.json()
              })
              .then(function (payload) {
                if (!alive.current || ticket !== request.current) return
                setState(function (prev) {
                  return Object.assign({}, prev, {
                    status: 'ready',
                    payload: payload,
                    error: null,
                    session: payload.session || null,
                  })
                })
              })
              .catch(function (err) {
                if (!alive.current || ticket !== request.current) return
                setState(function (prev) {
                  return Object.assign({}, prev, { status: 'failed', error: String((err && err.message) || err) })
                })
              })
          },
          [],
        )

        React.useEffect(function () {
          alive.current = true
          load(sessionFromLocation())
          return function () {
            alive.current = false
            request.current++
          }
        }, [])

        var payload = state.payload
        var data = payload && payload.data ? payload.data : null
        // No session in the URL: the server hands back the live list, so the
        // panel can say exactly which session it is showing instead of guessing.
        var session = state.session || null
        var sessions = (payload && payload.sessions) || []

        var head = h(
          'div',
          { style: S.head },
          h('div', { style: S.brand }, h(Icon, null), h('span', { style: S.brandText }, t('Go 上下文', 'Go Context'))),
          h('div', { style: S.headRight },
            h('select', {
              value: session || '',
              onChange: function (e) {
                var next = e.target.value
                setState(function (prev) {
                  return Object.assign({}, prev, { session: next, status: 'loading' })
                })
                load(next)
              },
              style: S.select,
              'aria-label': t('选择会话', 'Choose a session'),
            },
              [
                h('option', { key: '', value: '' }, sessions.length > 0 ? t('全部会话', 'All sessions') : t('未指定会话', 'No session')),
              ].concat(
                sessions.map(function (row) {
                  return h('option', { key: row.id, value: row.id }, shortId(row.id))
                }),
              ),
            ),
            h('button', {
              type: 'button',
              style: S.button,
              onClick: function () {
                load(session)
              },
            }, t('刷新', 'Refresh')),
          ),
        )

        if (state.status === 'failed') {
          return h('div', { style: S.root }, head, h('p', { style: S.error }, t('读取失败：', 'Failed: ') + state.error))
        }
        if (data === null) {
          return h('div', { style: S.root }, head, h('p', { style: S.muted }, t('正在读取会话数据…', 'Reading session data…')))
        }

        var bar = h(
          'div',
          { style: S.tabs, role: 'tablist' },
          PAGES.map(function (page, index) {
            return h('button', {
              key: page.id,
              type: 'button',
              role: 'tab',
              'aria-selected': index === state.page,
              id: 'go-context-tab-' + index,
              'aria-controls': 'go-context-body',
              tabIndex: index === state.page ? 0 : -1,
              onKeyDown: function (e) {
                var next = e.key === 'ArrowRight' ? (index + 1) % PAGES.length : e.key === 'ArrowLeft' ? (index + PAGES.length - 1) % PAGES.length : e.key === 'Home' ? 0 : e.key === 'End' ? PAGES.length - 1 : null
                if (next === null) return
                e.preventDefault()
                setState(function (prev) { return Object.assign({}, prev, { page: next }) })
                e.currentTarget.parentElement.querySelectorAll('[role=tab]')[next].focus()
              },
              style: index === state.page ? S.tabOn : S.tab,
              onClick: function () {
                setState(function (prev) {
                  return Object.assign({}, prev, { page: index })
                })
              },
            }, t(page.zh, page.en))
          }),
        )

        var note = session === null && sessions.length === 0
          ? t('没有正在进行的会话，显示未知。', 'No live session; values stay unknown.')
          : null

        return h(
          'div',
          { style: S.root },
          head,
          note === null ? null : h('p', { style: S.muted }, note),
          bar,
          h('div', { style: S.body, role: 'tabpanel', id: 'go-context-body', 'aria-labelledby': 'go-context-tab-' + state.page }, renderPage(PAGES[state.page].id, data, state.page, { load: load, session: session })),
          h('p', { style: S.foot }, pick(data, 'footnote') ? pick(data, isEnglish() ? 'footnote.en' : 'footnote.zh') : ''),
        )
      }

      /* Page renderers live below, one function per tab. */

      /** Colors for the tone words the data already carries. */
      function toneColor(tone) {
        if (tone === 'good') return '#2f9e44'
        if (tone === 'warn') return '#d98410'
        if (tone === 'bad') return '#c0392b'
        return '#4c7fd0'
      }

      function text(value) {
        return value === undefined || value === null || value === '' ? '—' : String(value)
      }

      /** The session the page was opened for, when the URL carries one. */
      function sessionFromLocation() {
        try {
          var url = new URL(window.location.href)
          var named = url.searchParams.get('session') || url.searchParams.get('sessionId')
          if (named) return named
          var hash = url.hash.replace(/^#\/?/, '')
          var parts = hash.split('/').filter(function (piece) {
            return piece !== ''
          })
          return parts.length >= 2 && ['session', 'sessions', 'chat'].indexOf(parts[0]) >= 0 ? decodeURIComponent(parts[parts.length - 1]) : ''
        } catch (e) {
          return ''
        }
      }

      function shortId(id) {
        if (typeof id !== 'string') return '—'
        return id.length > 12 ? id.slice(0, 8) + '…' : id
      }

      function Metric(props) {
        return h(
          'div',
          { style: S.metric },
          h('div', { style: S.metricLabel }, props.label),
          h('div', { style: S.metricValue, title: text(props.value) }, text(props.value)),
          props.caption ? h('div', { style: S.metricSub }, props.caption) : null,
        )
      }

      function Card(props) {
        return h(
          'section',
          { style: S.card },
          props.title ? h('h4', { style: S.cardTitle }, props.title) : null,
          props.children,
        )
      }

      function Bar(props) {
        var fraction = typeof props.value === 'number' && isFinite(props.value) ? Math.max(0, Math.min(1, props.value)) : 0
        return h(
          'div',
          { style: S.track },
          h('div', { style: Object.assign({}, S.fill, { width: (fraction * 100).toFixed(1) + '%', background: toneColor(props.tone) }) }),
        )
      }

      function Ring(props) {
        var fraction = typeof props.value === 'number' && isFinite(props.value) ? Math.max(0, Math.min(1, props.value)) : 0
        var radius = 26
        var length = 2 * Math.PI * radius
        return h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: 12 } },
          h(
            'svg',
            { width: 66, height: 66, viewBox: '0 0 66 66', role: 'img', 'aria-label': text(props.label) },
            h('circle', { cx: 33, cy: 33, r: radius, fill: 'none', stroke: 'rgba(127,127,127,.2)', strokeWidth: 6 }),
            h('circle', {
              cx: 33,
              cy: 33,
              r: radius,
              fill: 'none',
              stroke: toneColor(props.tone),
              strokeWidth: 6,
              strokeLinecap: 'round',
              strokeDasharray: length.toFixed(1),
              strokeDashoffset: (length * (1 - fraction)).toFixed(1),
              transform: 'rotate(-90 33 33)',
            }),
            h('text', { x: 33, y: 37, textAnchor: 'middle', fontSize: 15, fontWeight: 650, fill: 'currentColor' }, text(props.label)),
          ),
          h(
            'div',
            { style: { display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 } },
            h('div', { style: { fontWeight: 600 } }, text(props.caption)),
            h('div', { style: S.itemSub }, text(props.hint)),
          ),
        )
      }

      /** A two-series line: input above, output below, on one 0-max scale. */
      function LineChart(props) {
        var all = props.series.reduce(function (acc, series) {
          return acc.concat(series.values || [])
        }, [])
        var max = all.reduce(function (acc, value) {
          return typeof value === 'number' && value > acc ? value : acc
        }, 0)
        var width = 100
        var height = 40
        var step = props.labels.length > 1 ? width / (props.labels.length - 1) : width
        var colors = ['#4c7fd0', '#7a5cd0']
        var paths = props.series.map(function (series, index) {
          var points = (series.values || []).map(function (value, i) {
            var y = max === 0 ? height : height - (Math.max(0, Number(value) || 0) / max) * height
            return (i * step).toFixed(2) + ',' + y.toFixed(2)
          })
          return h('polyline', {
            key: index,
            points: points.join(' '),
            fill: 'none',
            stroke: colors[index % colors.length],
            strokeWidth: 1.6,
            strokeLinejoin: 'round',
            vectorEffect: 'non-scaling-stroke',
          })
        })
        return h(
          'div',
          { style: { display: 'flex', flexDirection: 'column', gap: 4 } },
          h(
            'svg',
            { viewBox: '-2 -2 ' + (width + 4) + ' ' + (height + 4), preserveAspectRatio: 'none', style: { width: '100%', height: 90 }, role: 'img', 'aria-label': props.series.map(function (series) { return series.name }).join(', ') },
            paths,
          ),
          h(
            'div',
            { style: { display: 'flex', gap: 10, fontSize: 11, opacity: 0.7, flexWrap: 'wrap' } },
            props.series.map(function (series, index) {
              return h('span', { key: index, style: { display: 'inline-flex', alignItems: 'center', gap: 4 } },
                h('span', { style: { width: 8, height: 8, borderRadius: 2, background: colors[index % colors.length], display: 'inline-block' } }),
                series.name,
              )
            }),
          ),
        )
      }

      function SwitchRow(props) {
        return h(
          'div',
          { style: { display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' } },
          h('span', { style: Object.assign({}, S.itemSub, { minWidth: 42 }) }, props.label),
          props.options.map(function (option) {
            var on = option.value === props.value
            return h('button', {
              key: option.value,
              type: 'button',
              style: on ? S.tabOn : S.tab,
              'aria-pressed': on,
              onClick: function () {
                if (on !== true) props.onPick(option.value)
              },
            }, option.label)
          }),
        )
      }

      function Items(props) {
        var rows = props.items || []
        if (rows.length === 0) return h('p', { style: S.muted }, t('暂无数据', 'Nothing yet'))
        return h(
          'div',
          null,
          rows.map(function (item, index) {
            var row = item && typeof item === 'object' ? item : { title: item }
            return h(
              'div',
              { key: index, style: S.item },
              h(
                'div',
                { style: S.rowLine },
                h('span', { style: S.itemTitle }, text(row.title)),
                row.trailing === undefined || row.trailing === null ? null : h('span', { style: S.itemSub }, text(row.trailing)),
              ),
              row.subtitle === undefined || row.subtitle === null ? null : h('div', { style: S.itemSub }, text(row.subtitle)),
            )
          }),
        )
      }

      /** One tab's body. Every branch reads only paths the data really has. */
      function renderPage(page, data, index, helpers) {
        var en = isEnglish()
        var ui = pick(data, 'tabs.ui') || {}
        if (page === 'overview') {
          var usage = pick(data, 'usage') || {}
          var notice = pick(data, 'notice') || {}
          var model = pick(data, 'model') || {}
          var breakdown = pick(data, 'breakdown') || {}
          var activity = pick(data, 'tabs.activity') || {}
          var cats = en ? breakdown.categoriesEn || [] : breakdown.categoriesZh || []
          var values = breakdown.values || []
          return [
            h('div', { key: 'metrics', style: S.grid },
              h(Metric, { label: t('占用', 'Used'), value: pick(usage, 'percent'), caption: pick(usage, 'levelText') && (en ? pick(usage, 'level') : pick(usage, 'levelText')) }),
              h(Metric, { label: t('tokens / 窗口', 'tokens / window'), value: pick(usage, 'ratioText') }),
              h(Metric, { label: t('剩余可用', 'Remaining'), value: pick(usage, 'remainingText') }),
              h(Metric, { label: t('状态', 'State'), value: en ? pick(data, 'badge.textEn') : pick(data, 'badge.text'), caption: en ? pick(data, 'source.en') : pick(data, 'source.zh') }),
            ),
            h(Card, { key: 'ring', title: t('压力环', 'Pressure') },
              h(Ring, {
                value: pick(usage, 'fraction'),
                tone: pick(usage, 'ringTone'),
                label: pick(usage, 'percent'),
                caption: pick(usage, 'ratioText'),
                hint: en ? pick(usage, 'levelTextEn') : pick(usage, 'levelText'),
              }),
            ),
            h('p', { key: 'notice', style: Object.assign({}, S.card, { margin: 0, borderColor: toneColor(notice.tone) }) }, text(en ? notice.en : notice.zh)),
            h(Card, { key: 'breakdown', title: t('分区构成', 'Breakdown') },
              cats.map(function (name, i) {
                var value = values[i] === undefined || values[i] === null ? null : Number(values[i])
                var total = values.reduce(function (acc, next) {
                  return acc + (Number(next) || 0)
                }, 0)
                return h('div', { key: name, style: { display: 'flex', flexDirection: 'column', gap: 3 } },
                  h('div', { style: S.rowLine }, h('span', null, name), h('span', { style: S.itemSub }, text(value))),
                  h(Bar, { value: total === 0 ? 0 : value / total, tone: 'info' }),
                )
              }),
            ),
            h(Card, { key: 'model', title: t('模型与窗口', 'Model and window') },
              h(Items, { items: (en ? model.rowsEn : model.rowsZh) || [] }),
            ),
            h(Card, { key: 'activity', title: t('事件统计', 'Activity') },
              ((en ? activity.rowsEn : activity.rowsZh) || []).map(function (row) {
                return h('div', { key: String(row[0]), style: S.rowLine }, h('span', null, text(row[0])), h('span', { style: S.itemSub }, text(row[1])))
              }),
              h('p', { style: S.itemSub }, text(en ? activity.timingEn : activity.timingZh)),
            ),
            h(Card, { key: 'commands', title: t('命令排行', 'Commands') },
              h(Items, { items: (en ? activity.commandsEn : activity.commandsZh) || [] }),
              h('p', { style: S.itemSub }, text(en ? pick(activity, 'note.en') : pick(activity, 'note.zh'))),
            ),
          ]
        }
        if (page === 'trend') {
          var trend = pick(data, 'tabs.trend') || {}
          return [
            h(Card, { key: 'switches', title: t('口径', 'Shape') },
              h(SwitchRow, {
                label: t('粒度', 'Step'),
                value: ui.granularity,
                options: [{ value: 'turn', label: t('轮', 'Turn') }, { value: 'step', label: t('步', 'Step') }],
                onPick: function (value) {
                  helpers.load(helpers.session, { granularity: value })
                },
              }),
              h(SwitchRow, {
                label: t('模式', 'Mode'),
                value: ui.trendMode,
                options: [{ value: 'total', label: t('累计', 'Total') }, { value: 'delta', label: t('增量', 'Delta') }],
                onPick: function (value) {
                  helpers.load(helpers.session, { trendMode: value })
                },
              }),
            ),
            h(Card, { key: 'line', title: t('最近采样', 'Recent samples') },
              h(LineChart, {
                labels: trend.labels || [],
                series: [
                  { name: t('输入', 'Input'), values: trend.inputValues || [] },
                  { name: t('输出', 'Output'), values: trend.outputValues || [] },
                ],
              }),
              h('p', { style: S.itemSub }, text(en ? trend.caption && trend.caption.en : trend.caption && trend.caption.zh)),
            ),
            h(Card, { key: 'table', title: t('逐轮', 'Per turn') },
              h(Items, {
                items: (trend.rows || []).map(function (row) {
                  return { title: text(row[0]) + ' · ' + t('输入 ', 'In ') + text(row[1]), subtitle: t('输出 ', 'Out ') + text(row[2]) + ' · ' + t('缓存 ', 'cache ') + text(row[3]) }
                }),
              }),
            ),
          ]
        }
        if (page === 'tools' || page === 'files') {
          var tab = pick(data, page === 'tools' ? 'tabs.tools' : 'tabs.files') || {}
          var items = (en ? tab.itemsEn : tab.itemsZh) || []
          var sortValue = page === 'tools' ? ui.toolSort : ui.fileSort
          var options = page === 'tools'
            ? [{ value: 'count', label: t('次数', 'Calls') }, { value: 'name', label: t('名称', 'Name') }]
            : [{ value: 'count', label: t('次数', 'Calls') }, { value: 'lines', label: t('行数', 'Lines') }, { value: 'latest', label: t('最近', 'Latest') }]
          return [
            h(Card, { key: 'sort', title: t('排序', 'Order') },
              h(SwitchRow, {
                label: t('按', 'By'),
                value: sortValue,
                options: options,
                onPick: function (value) {
                  var patch = {}
                  patch[page === 'tools' ? 'toolSort' : 'fileSort'] = value
                  helpers.load(helpers.session, patch)
                },
              }),
              tab.totalText ? h('p', { style: S.itemSub }, text(tab.totalText)) : null,
            ),
            h(Card, { key: 'list', title: t(page === 'tools' ? '调用统计' : '读写的文件', page === 'tools' ? 'Tool calls' : 'Files touched') },
              h(Items, { items: items }),
              h('p', { style: S.itemSub }, text(en ? tab.caption && tab.caption.en : tab.caption && tab.caption.zh)),
            ),
          ]
        }
        if (page === 'events') {
          var events = pick(data, 'tabs.events') || {}
          return h(Card, { title: t('事件流', 'Event feed') },
            h(Items, { items: (en ? events.itemsEn : events.itemsZh) || [] }),
            h('p', { style: S.itemSub }, text(en ? events.caption && events.caption.en : events.caption && events.caption.zh)),
          )
        }
        if (page === 'compaction') {
          var status = pick(data, 'status') || {}
          var compactions = pick(data, 'compactions') || {}
          return [
            h(Card, { key: 'status', title: t('当前状态', 'Now') },
              h('div', { style: S.rowLine },
                h('span', null, text(en ? status.textEn : status.textZh)),
                h('span', { style: S.itemSub }, text(compactions.count === undefined ? '' : compactions.count) + ' ' + t('次', 'runs')),
              ),
              h('p', { style: S.itemSub }, text(en ? compactions.totalTextEn : compactions.totalTextZh)),
            ),
            h(Card, { key: 'list', title: t('最近压缩', 'Recent compaction') },
              h(Items, { items: (en ? compactions.itemsEn : compactions.itemsZh) || [] }),
            ),
          ]
        }
        var fleet = pick(data, 'tabs.fleet') || {}
        return h(Card, { title: t('会话', 'Sessions') },
          h(Items, { items: (en ? fleet.itemsEn : fleet.itemsZh) || [] }),
          h('p', { style: S.itemSub }, text(en ? fleet.caption && fleet.caption.en : fleet.caption && fleet.caption.zh)),
          h('p', { style: S.itemSub }, text(en ? fleet.archiveStatusEn : fleet.archiveStatusZh)),
          h('p', { style: S.itemSub }, text(en ? fleet.insightsEn : fleet.insightsZh)),
          h('p', { style: S.itemSub }, h('strong', null, t('计费估算', 'Cost estimate'))),
          h('p', { style: S.itemSub }, text(en ? fleet.costTotalEn : fleet.costTotalZh)),
          h('p', { style: S.itemSub }, text(en ? fleet.costRateEn : fleet.costRateZh)),
          h(Items, { items: (en ? fleet.costItemsEn : fleet.costItemsZh) || [] }),
          h('p', { style: S.itemSub }, text(en ? fleet.costNoteEn : fleet.costNoteZh)),
        )
      }
    },
  })
})()
