import assert from 'node:assert/strict'
import test from 'node:test'
import { commandActivity, eventFeed, fileActivity, sessionCounts, timingStats, toolCallBlocks, toolCalls } from '../lib/collect.js'

// Field names mirror a real `session.v4.jsonl` export; every value is synthetic.
function session(events) {
  return { id: 's1', snapshotEvents: () => events }
}

const stepStart = (seq, turn, step, time) => ({ type: 'step/start', seq, time, data: { turn, step } })

const assistant = (seq, turn, step, time, usage, stream) => ({
  type: 'assistant/message',
  seq,
  time,
  data: { turn, step, message: { role: 'assistant', content: [] }, usage, stream },
})

const call = (seq, time, turn, step, callId, name, args) => ({
  type: 'tool/call',
  seq,
  time,
  data: { turn, step, callId, name, arguments: JSON.stringify(args) },
})

const result = (seq, time, turn, step, callId, exitCode, isError = false) => ({
  type: 'tool/result',
  seq,
  time,
  data: { turn, step, message: { role: 'tool', toolCallId: callId, content: [], isError }, meta: exitCode === null ? {} : { opsShell: { exitCode } } },
})

test('host tool/call events are recognised as tool calls', () => {
  const event = call(1, 1000, 1, 1, 'c1', 'ops_bash', { cmd: 'npm test' })
  const blocks = toolCallBlocks(event)
  assert.equal(blocks.length, 1)
  assert.equal(blocks[0].name, 'ops_bash')
  assert.equal(blocks[0].id, 'c1')
  assert.deepEqual(toolCalls(session([event])), [{ name: 'ops_bash', count: 1, last: 1000 }])
})

test('commands pair with their result for exit code and duration', () => {
  const events = [
    call(1, 2000, 2, 1, 'c1', 'ops_bash', { cmd: 'npm test' }),
    result(2, 2500, 2, 1, 'c1', 0),
    call(3, 3000, 2, 2, 'c2', 'ops_bash', { cmd: 'npm run check' }),
    result(4, 4100, 2, 2, 'c2', 1, true),
  ]
  const rows = commandActivity(session(events))
  assert.equal(rows.length, 2)
  assert.equal(rows[0].cmd, 'npm run check', 'newest first')
  assert.equal(rows[0].exit, 1)
  assert.equal(rows[0].failed, true)
  assert.equal(rows[0].ms, 1100)
  assert.equal(rows[1].cmd, 'npm test')
  assert.equal(rows[1].failed, false)
  assert.equal(rows[1].ms, 500)
})

test('a shell call without cmd argument still counts as a command', () => {
  const events = [call(1, 10, 1, 1, 'c1', 'bash', {}), result(2, 20, 1, 1, 'c1', null)]
  const rows = commandActivity(session(events))
  assert.equal(rows.length, 1)
  assert.equal(rows[0].cmd, 'bash')
  assert.equal(rows[0].exit, null)
  assert.equal(rows[0].failed, false, 'unknown exit is not a failure')
})

test('timing reads first token latency and generation span from stream times', () => {
  const events = [
    stepStart(1, 1, 1, 1000),
    assistant(2, 1, 1, 900, { inputTokens: 100, outputTokens: 10, totalTokens: 110 }, [
      { type: 'chunk', time: 1200, chunk: {} },
      { type: 'text-chunks', time: 1800, chunk: {} },
    ]),
  ]
  const timing = timingStats(session(events))
  assert.equal(timing.ttftMs, 200, '1200 - 1000')
  assert.equal(timing.genMs, 600, '1800 - 1200')
  assert.equal(timing.steps, 1)
})

test('timing sums tool time and ignores results without a matching call', () => {
  const events = [
    call(1, 100, 1, 1, 'c1', 'read', { path: 'a.js' }),
    result(2, 350, 1, 1, 'c1', null),
    result(3, 400, 1, 2, 'orphan', null),
  ]
  const timing = timingStats(session(events))
  assert.equal(timing.toolMs, 250)
  assert.equal(timing.toolCalls, 1)
  assert.equal(timing.ttftMs, null)
})

test('session counts cover turns, steps, requests, commands and compaction', () => {
  const events = [
    { type: 'turn/start', seq: 1, time: 1, data: { turn: 1 } },
    stepStart(2, 1, 1, 2),
    { type: 'user/message', seq: 3, time: 3, data: { id: 'u1', content: [], role: 'user' } },
    assistant(4, 1, 1, 4, { inputTokens: 10, outputTokens: 1, totalTokens: 11 }, []),
    call(5, 5, 1, 1, 'c1', 'ops_bash', { cmd: 'ls' }),
    { type: 'compaction/summary', seq: 6, time: 6, data: { shadowedTokenCount: 5000, shadowedSeqs: [1, 2] } },
    { type: 'compaction/prune', seq: 7, time: 7, data: {} },
  ]
  assert.deepEqual(sessionCounts(session(events)), {
    turns: 1,
    steps: 1,
    requests: 1,
    commands: 1,
    compactions: 1,
    prunes: 1,
    shadowedTokens: 5000,
    userMessages: 1,
  })
})

test('file activity reads the host call arguments JSON', () => {
  const events = [call(1, 50, 1, 1, 'c1', 'read', { path: 'lib/view.js' }), call(2, 60, 1, 2, 'c2', 'write', { path: 'lib/view.js', content: 'a\nb\nc' })]
  const files = fileActivity(session(events))
  const entry = files.find((row) => row.path === 'lib/view.js')
  assert.ok(entry, 'path parsed from the arguments string')
  assert.equal(entry.count, 2)
  assert.equal(entry.lines, 3)
  assert.equal(entry.last, 60)
})

test('event feed reports compaction tokens from the host field', () => {
  const events = [{ type: 'compaction/summary', seq: 9, time: 90, data: { shadowedTokenCount: 400 } }]
  const feed = eventFeed(session(events), 5)
  assert.equal(feed[0].type, 'compaction/summary')
  assert.equal(feed[0].tokens, 400)
})
