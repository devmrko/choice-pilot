import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as workerModule from './worker'
import { History } from './history'
import type { OrcaWorkerApi } from 'orca/worker'
const main = { default: (orca: OrcaWorkerApi) => workerModule.default(orca, new History(':memory:'), terminalId => orca.host.call('terminal.read', { terminalId, maxLines: 80 })), deactivate: workerModule.deactivate }
const lines = ['어떻게 진행할까요?', '1. 중지', '2. 계속 진행 (권장)', '번호를 선택하세요:']
const context = { workspaceId: 'w1', branch: 'main', displayName: 'Demo', terminals: [{ id: 't1', title: 'A' }, { id: 't2', title: 'B' }] }
const agent = (terminalId = 't1', sessionId = 's1') => ({ terminalId, sessionId, title: sessionId, agent: 'claude', state: 'waiting', stateStartedAt: 0 })
const event = (terminalId = 't1') => ({ workspaceId: 'w1', paneKey: terminalId, terminalId, state: 'waiting' as const, receivedAt: 1 })
const key = (sessionId = 's1', terminalId = 't1') => `agent:w1:${sessionId}:${terminalId}`
const config = { key: key(), mode: 'recommended' as const, preferred: '' }
test('the identical question is answered again after the previous window closes', async () => {
  let time = 100
  const host = hostWith()
  const module = { default: (orca: OrcaWorkerApi) => workerModule.default(orca, new History(':memory:'),
    terminalId => orca.host.call('terminal.read', { terminalId, maxLines: 80 }), () => time), deactivate: workerModule.deactivate }
  const worker = await mountWorker(module, { host })
  try {
    await worker.request('pilot.start', config)
    await worker.emit('agent.status.changed', event())
    await worker.emit('agent.status.changed', event())
    assert.equal(host.callsOf('terminal.sendText').length, 1)
    host.respond('terminal.read', { lines: ['Running the task', 'Progress: 1/2'], truncated: false })
    await worker.emit('agent.status.changed', event())
    time += 2000
    await worker.emit('agent.status.changed', event())
    host.respond('terminal.read', { lines, truncated: false })
    await worker.emit('agent.status.changed', event())
    assert.equal(host.callsOf('terminal.sendText').length, 2)
    assert.equal((await worker.request('pilot.history', { page: 1 })).total, 2)
    await worker.emit('agent.status.changed', event())
    assert.equal(host.callsOf('terminal.sendText').length, 2)
  } finally { await worker.deactivate() }
})
test('a transient blank frame does not unlock a still-visible question', async () => {
  const host = hostWith(), worker = await mountWorker(main, { host })
  try {
    await worker.request('pilot.start', config); await worker.emit('agent.status.changed', event())
    host.respond('terminal.read', { lines: [], truncated: false })
    await worker.emit('agent.status.changed', event())
    host.respond('terminal.read', { lines, truncated: false })
    await worker.emit('agent.status.changed', event())
    assert.equal(host.callsOf('terminal.sendText').length, 1)
  } finally { await worker.deactivate() }
})
test('a verified input menu works when Orca still reports the agent as working', async () => {
  const host = hostWith({ 'agents.list': { agents: [{ ...agent(), state: 'working' }] } })
  const worker = await mountWorker(main, { host })
  try {
    await worker.request('pilot.start', config)
    await worker.emit('agent.status.changed', event())
    assert.equal(host.callsOf('terminal.sendText').length, 1)
  } finally { await worker.deactivate() }
})
function hostWith(results: Record<string, unknown> = {}) {
  return mockHost({ results: {
    'workspace.readContext': context, 'agents.list': { agents: [agent(), agent('t2', 's2')] },
    'terminal.read': { lines, truncated: false }, 'terminal.sendText': { accepted: true }, ...results
  } })
}
test('each session has independent rules, duplicate suppression and stop', async () => {
  const host = hostWith(), worker = await mountWorker(main, { host })
  try {
    await worker.emit('agent.status.changed', event())
    assert.equal(host.callsOf('terminal.sendText').length, 0)
    await worker.request('pilot.start', config)
    await worker.request('pilot.start', { key: key('s2', 't2'), mode: 'first', preferred: '' })
    await Promise.all([worker.emit('agent.status.changed', event()), worker.emit('agent.status.changed', event())])
    await worker.emit('agent.status.changed', event('t2'))
    assert.deepEqual(host.callsOf('terminal.sendText'), [
      { terminalId: 't1', text: '2', enter: true }, { terminalId: 't2', text: '1', enter: true }
    ])
    const records = await worker.request('pilot.history', { page: 1 })
    assert.equal(records.total, 2)
    assert.equal(records.items[0].outcome, 'accepted')
    assert.equal(records.items[0].reasonSource, 'rule')
    await worker.request('pilot.stop', { key: key() })
    const snapshot = await worker.request('pilot.get')
    assert.equal(snapshot.states.find(s => s.session.key === key())?.enabled, false)
    assert.equal(snapshot.states.find(s => s.session.key === key('s2', 't2'))?.enabled, true)
    await worker.emit('agent.status.changed', event())
    assert.equal(host.callsOf('terminal.sendText').length, 2)
    await worker.command('stop')
    assert.equal((await worker.request('pilot.get')).states.some(s => s.enabled), false)
    assert.deepEqual(worker.refusals, [])
  } finally { await worker.deactivate() }
})
test('new session in the same terminal stops the old session before reading', async () => {
  const host = hostWith(), worker = await mountWorker(main, { host })
  try {
    await worker.request('pilot.start', config)
    host.respond('agents.list', { agents: [agent('t1', 'replacement')] })
    await worker.emit('agent.status.changed', event())
    assert.equal(host.callsOf('terminal.read').length, 0)
    assert.equal(host.callsOf('terminal.sendText').length, 0)
    assert.equal((await worker.request('pilot.get')).states[0].enabled, false)
  } finally { await worker.deactivate() }
})
test('session change between reading and sending never receives an earlier answer', async () => {
  const host = hostWith()
  let reads = 0
  host.respond('terminal.read', () => {
    if (++reads === 2) host.respond('agents.list', { agents: [agent('t1', 'new')] })
    return { lines, truncated: false }
  })
  const worker = await mountWorker(main, { host })
  try {
    await worker.request('pilot.start', config); await worker.emit('agent.status.changed', event())
    assert.equal(host.callsOf('terminal.sendText').length, 0)
  } finally { await worker.deactivate() }
})
test('screen changes prevent stale input', async () => {
  {
    const host = hostWith(), worker = await mountWorker(main, { host })
    let reads = 0
    host.respond('terminal.read', () => {
      return { lines: ++reads > 1 ? ['Finished', '$'] : lines, truncated: false }
    })
    try {
      await worker.request('pilot.start', config); await worker.emit('agent.status.changed', event())
      assert.equal(host.callsOf('terminal.sendText').length, 0)
    } finally { await worker.deactivate() }
  }
})
test('ambiguous send fails once and is not retried after rearming or worker restart', async () => {
  const host = hostWith({ 'terminal.sendText': () => { throw new Error('transport lost') } })
  let worker = await mountWorker(main, { host })
  try {
    await worker.request('pilot.start', config); await worker.emit('agent.status.changed', event())
    assert.equal((await worker.request('pilot.get')).states[0].enabled, false)
    assert.equal((await worker.request('pilot.history', { page: 1 })).items[0].outcome, 'unknown')
    await worker.deactivate(); worker = await mountWorker(main, { host })
    assert.equal((await worker.request('pilot.get')).states.length, 0)
    await worker.request('pilot.start', config); await worker.emit('agent.status.changed', event())
    assert.equal(host.callsOf('terminal.sendText').length, 1)
  } finally { await worker.deactivate() }
})
test('agent without session id is not offered and generic terminal stops when an agent starts', async () => {
  const host = hostWith({ 'agents.list': { agents: [{ ...agent(), sessionId: null }] } })
  const worker = await mountWorker(main, { host })
  try {
    const snapshot = await worker.request('pilot.get')
    assert.equal(snapshot.sessions.some(s => s.terminalId === 't1'), false)
    await worker.request('pilot.start', { key: 'terminal:t2', mode: 'second', preferred: '' })
    host.respond('agents.list', { agents: [agent('t2', 'new')] })
    await worker.emit('agent.status.changed', event('t2'))
    assert.equal(host.callsOf('terminal.sendText').length, 0)
    assert.equal((await worker.request('pilot.get')).states[0].enabled, false)
  } finally { await worker.deactivate() }
})
