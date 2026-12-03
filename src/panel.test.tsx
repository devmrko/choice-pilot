import { assert, mockHost, mount, test } from 'orca/testing'
import type { Snapshot, State } from './protocol'
import * as panel from './panel'
test('history shows Reason and choice with pagination and session filter', async () => {
  const requests: { page: number; anchor?: number; sessionKey?: string }[] = []
  const host = mockHost({ requests: {
    'pilot.get': () => ({ sessions: [], states: [] }),
    'pilot.history': input => {
      requests.push(input)
      return { page: input.page, pageSize: 20, total: input.sessionKey ? 1 : 21, anchor: 21,
        items: [{ id: input.page === 1 ? 21 : 1, attemptId: 'x', createdAt: '2026-12-03T00:00:00Z', sessionKey: 's', sessionTitle: 'History session',
          choiceNumber: '2', choiceTitle: input.page === 1 ? 'Continue' : 'Earlier choice', reason: 'Verify selected records.', reasonSource: 'screen', mode: 'recommended', outcome: 'accepted' }] }
    }
  } })
  const view = await mount(panel, { host })
  try {
    await view.press({ text: '선택 이력' })
    assert.ok(view.find({ text: '2번 · Continue' }), JSON.stringify(view.tree()))
    assert.ok(view.find({ text: 'Reason: Verify selected records.' }))
    await view.press({ text: '다음' })
    assert.equal(requests.at(-1)?.page, 2); assert.equal(requests.at(-1)?.anchor, 21)
    assert.ok(view.find({ text: '2번 · Earlier choice' }))
    await view.press({ text: '이 세션만 보기' })
    assert.equal(requests.at(-1)?.sessionKey, 's'); assert.equal(requests.at(-1)?.page, 1)
    assert.equal(view.find({ text: '다음' })?.disabled, true)
    await view.press({ text: '돌아가기' })
    assert.ok(view.find({ text: '자동 선택' }))
    assert.deepEqual(view.errors, []); assert.deepEqual(view.refusals, [])
  } finally { await view.unmount() }
})
test('same-workspace updates keep detail and draft; a real workspace switch returns to list', async () => {
  let sessions = [{ key: 'a', workspaceId: 'w', terminalId: 't', sessionId: 's', title: 'Session a' }]
  const host = mockHost({ requests: { 'pilot.get': () => ({ sessions, states: [] }) } })
  const view = await mount(panel, { host })
  try {
    await view.press({ text: /Session a/ })
    await view.select({ label: '선택 규칙' }, 'contains')
    await view.type({ label: '찾을 문구' }, '계속')
    const context = { workspaceId: 'w', branch: 'main', displayName: 'Demo', terminals: [{ id: 't', title: 'Renamed' }] }
    for (let i = 0; i < 3; i++) await view.emit('workspace.changed', { context })
    assert.ok(view.find({ text: '세션 자동 선택' }))
    assert.equal(view.valueOf({ label: '찾을 문구' }), '계속')
    // Transiently missing agent data must not replace the screen being edited.
    sessions = []
    await view.emit('workspace.changed', { context })
    assert.ok(view.find({ text: '세션 자동 선택' }))
    assert.equal(view.valueOf({ label: '찾을 문구' }), '계속')
    await view.emit('workspace.changed', { context: { ...context, workspaceId: 'other' } })
    assert.equal(view.find({ text: '세션 자동 선택' }), null)
    assert.ok(view.find({ text: '자동 선택' }))
    assert.deepEqual(view.errors, []); assert.deepEqual(view.refusals, [])
  } finally { await view.unmount() }
})
test('drill into one session, set a rule, return and configure another', async () => {
  const sessions = ['a', 'b'].map(id => ({ key: id, workspaceId: 'w', terminalId: id, sessionId: id, title: 'Session ' + id }))
  const states: State[] = []
  const snapshot = (): Snapshot => ({ sessions, states })
  const host = mockHost({ requests: {
    'pilot.get': snapshot,
    'pilot.start': input => {
      states.push({ session: sessions.find(s => s.key === input.key)!, mode: input.mode, preferred: input.preferred, enabled: true, message: 'waiting', lastChoice: '' })
      return snapshot()
    },
    'pilot.stop': ({ key }) => { states.find(s => s.session.key === key)!.enabled = false; return snapshot() }
  } })
  const view = await mount(panel, { host })
  await view.press({ text: /Session a/ })
  await view.select({ label: '선택 규칙' }, 'contains')
  await view.type({ label: '찾을 문구' }, '계속')
  await view.press({ text: '이 세션 자동 선택 시작' })
  assert.equal(states[0].session.key, 'a'); assert.equal(states[0].preferred, '계속')
  await view.press({ text: '세션 목록으로' })
  await view.press({ text: /Session b/ })
  assert.equal(view.valueOf({ label: '선택 규칙' }), 'recommended')
  await view.press({ text: '이 세션 자동 선택 시작' })
  assert.equal(states.filter(s => s.enabled).length, 2)
  await view.press({ text: '이 세션 중지' })
  assert.equal(states[0].enabled, true); assert.equal(states[1].enabled, false)
  assert.deepEqual(view.errors, []); assert.deepEqual(view.refusals, [])
  await view.unmount()
})
