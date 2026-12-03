import { defineCheck } from 'orca/testing'
export default defineCheck({
  empty: {},
  ready: { results: {
    'workspace.readContext': { workspaceId: 'w1', branch: 'main', displayName: 'Demo', terminals: [{ id: 't1', title: 'Claude · 데모 A' }, { id: 't2', title: 'Codex · 데모 B' }] },
    'agents.list': { agents: [
      { terminalId: 't1', sessionId: 'session-a', title: 'A', agent: 'claude', state: 'waiting', stateStartedAt: 0 },
      { terminalId: 't2', sessionId: 'session-b', title: 'B', agent: 'codex', state: 'working', stateStartedAt: 0 }
    ] }
  } }
})
