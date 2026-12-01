import assert from 'node:assert/strict'
import test from 'node:test'
import { contextView } from '../lib/view.js'

const sections = (node) => !node || typeof node !== 'object' ? [] : [node, ...Object.values(node).flatMap(value => Array.isArray(value) ? value.flatMap(sections) : sections(value))]

test('native primary navigation keeps overview and trend directly accessible while retaining every detail page', () => {
  const view = contextView({}, { locale: 'zh-CN' })
  const main = view.children[0]
  assert.equal(main.items.length, 3)
  assert.deepEqual(main.items.slice(0, 2).map(item => item.label), ['概览', '趋势'])
  const more = main.items[2].children[0]
  assert.equal(more.type, 'accordion')
  for (const label of ['工具', '文件', '事件', '压缩', '编队']) assert.ok(more.items.some(item => item.label === label), label)
})

test('native trend leads with data and keeps both controls available inside one collapsed settings group', () => {
  const trend = contextView({}, {}).children[0].items[1].children
  assert.notEqual(trend[0].type, 'options')
  const settings = trend.find(node => node.type === 'collapsible' && sections(node).some(child => child.id === 'trend-granularity'))
  assert.equal(settings?.expanded, false)
  const row = settings.children.find(node => node.type === 'row')
  assert.deepEqual(row.children.map(child => child.id), ['trend-granularity', 'trend-mode'])
})

test('native overview collapses secondary breakdown and model information while exposing usage and remaining capacity', () => {
  const overview = contextView({}, {}).children[0].items[0].children
  const all = overview.flatMap(sections)
  const secondary = all.filter(node => node.type === 'collapsible')
  assert.ok(secondary.length >= 2)
  assert.ok(secondary.every(node => node.expanded === false))
  const values = all.map(node => node.value?.$)
  assert.ok(values.includes('data.usage.percent'))
  assert.ok(values.includes('data.usage.remainingText'))
})
