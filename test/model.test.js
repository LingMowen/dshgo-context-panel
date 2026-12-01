import test from 'node:test'
import assert from 'node:assert/strict'
import { requestInfo } from '../lib/collect.js'
import { contextData } from '../lib/view.js'

test('model limit label distinguishes output generation from total request limits', () => {
  const output = requestInfo({ requestContext: () => ({ maxOutputTokens: 4096, requestTokenLimit: 16000 }) })
  assert.equal(output.requestLimitKind, 'output')
  assert.equal(output.requestLimit, 4096)
  const rendered = contextData({ model: output })
  assert.equal(rendered.model.rowsZh[2].title, '输出 token 上限')
  assert.equal(rendered.model.rowsEn[2].title, 'Output token limit')
  const request = requestInfo({ requestContext: () => ({ requestTokenLimit: 16000 }) })
  assert.equal(request.requestLimitKind, 'request')
  assert.equal(request.requestLimit, 16000)
  assert.equal(contextData({ model: request }).model.rowsEn[2].title, 'Request token limit')
})
