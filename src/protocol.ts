export type Mode = 'recommended' | 'contains' | 'first' | 'second'
export type Config = { mode: Mode; preferred: string }
export type Session = { key: string; workspaceId: string; terminalId: string; sessionId: string | null; title: string }
export type State = Config & { session: Session; enabled: boolean; message: string; lastChoice: string }
export type Snapshot = { sessions: Session[]; states: State[] }
export type Outcome = 'pending' | 'accepted' | 'rejected' | 'unknown' | 'cancelled'
export type HistoryItem = {
  id: number; attemptId: string; createdAt: string; sessionKey: string; sessionTitle: string
  choiceNumber: string; choiceTitle: string; reason: string; reasonSource: 'screen' | 'rule'
  mode: Mode; outcome: Outcome
}
export type HistoryQuery = { page: number; sessionKey?: string; anchor?: number }
export type HistoryPage = { items: HistoryItem[]; page: number; pageSize: number; total: number; anchor: number }
declare module 'orca' {
  interface PluginRequests {
    'pilot.get': { output: Snapshot }
    'pilot.start': { input: Config & { key: string }; output: Snapshot }
    'pilot.stop': { input: { key: string }; output: Snapshot }
    'pilot.history': { input: HistoryQuery; output: HistoryPage }
  }
  interface PluginPanelEvents {
    'pilot.changed': { states: State[] }
    'pilot.historyChanged': { updated: true }
  }
}
