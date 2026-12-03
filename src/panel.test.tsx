import { assert, mockHost, mount, test } from 'orca/testing'
import type { Snapshot, State } from './protocol'
import * as panel from './panel'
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
