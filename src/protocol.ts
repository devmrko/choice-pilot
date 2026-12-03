export type Mode = 'recommended' | 'contains' | 'first' | 'second'
export type Config = { mode: Mode; preferred: string }
export type Session = { key: string; workspaceId: string; terminalId: string; sessionId: string | null; title: string }
export type State = Config & { session: Session; enabled: boolean; message: string; lastChoice: string }
export type Snapshot = { sessions: Session[]; states: State[] }
declare module 'orca' {
  interface PluginRequests {
    'pilot.get': { output: Snapshot }
    'pilot.start': { input: Config & { key: string }; output: Snapshot }
    'pilot.stop': { input: { key: string }; output: Snapshot }
  }
  interface PluginPanelEvents { 'pilot.changed': { states: State[] } }
}
