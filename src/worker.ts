import type { OrcaWorkerApi } from 'orca/worker'
import type { Config, Session, Snapshot, State } from './protocol'
import { createHash, randomUUID } from 'node:crypto'
import { parseMenu, choose, hasPendingMenu } from './choices'
import { History } from './history'
import { selectionReason } from './reason'
import { readScreen, type ScreenReader } from './screen'
type Entry = { state: State; generation: number; busy: boolean; absentSince: number | null }
let dispose: (() => void) | undefined
export default function activate(orca: OrcaWorkerApi, history = new History(), read: ScreenReader = readScreen, now = Date.now): void {
  const entries = new Map<string, Entry>()
  let epoch = 0
  const states = () => [...entries.values()].map(e => ({ ...e.state, session: { ...e.state.session } }))
  const publish = async () => {
    orca.panels.post('pilot.changed', { states: states() })
    const count = [...entries.values()].filter(e => e.state.enabled).length
    await orca.host.call('statusBar.update', { id: 'status', text: count ? `선택 자동화: ${count}개 세션` : '선택 자동화: 중지', tone: count ? 'accent' : 'neutral' })
  }
  const list = async (): Promise<Session[]> => {
    const context = await orca.host.call('workspace.readContext')
    if (!context?.workspaceId) return []
    const workspaceId = context.workspaceId
    const { agents } = await orca.host.call('agents.list', { workspaceId })
    const sessions: Session[] = []
    for (const terminal of context.terminals) {
      const agent = agents.find(a => a.terminalId === terminal.id)
      // An agent without a reliable session id cannot be armed as a generic terminal.
      if (agent && !agent.sessionId) continue
      const sessionId = agent?.sessionId ?? null
      const key = sessionId ? `agent:${workspaceId}:${sessionId}:${terminal.id}` : `terminal:${terminal.id}`
      sessions.push({ key, workspaceId, terminalId: terminal.id, sessionId, title: terminal.title || agent?.title || terminal.id })
    }
    return sessions
  }
  const snapshot = async (): Promise<Snapshot> => ({ sessions: await list(), states: states() })
  const stop = async (entry: Entry, message: string) => {
    entry.generation++; entry.state.enabled = false; entry.state.message = message; await publish()
  }
  const identity = async (entry: Entry) => {
    const session = entry.state.session
    const { agents } = await orca.host.call('agents.list', { workspaceId: session.workspaceId })
    const matches = agents.filter(a => a.terminalId === session.terminalId)
    if (!session.sessionId) return { valid: matches.length === 0, ready: true }
    const exact = matches.find(a => a.sessionId === session.sessionId)
    return { valid: !!exact, ready: exact?.state === 'waiting' || exact?.state === 'blocked' }
  }
  const tick = async (entry: Entry) => {
    if (entry.busy || !entry.state.enabled) return
    entry.busy = true
    const token = entry.generation, config = { ...entry.state }
    const active = () => entry.state.enabled && token === entry.generation
    let attemptId: string | undefined, sending = false
    try {
      const bound = await identity(entry)
      if (!active()) return
      if (!bound.valid) { await stop(entry, '세션이 변경되거나 종료되어 중지했습니다.'); return }
      const { lines } = await read(config.session.terminalId)
      if (!active()) return
      const menu = parseMenu(lines)
      const storageKey = 'attempt:' + createHash('sha256').update(config.session.key).digest('hex')
      if (!menu) {
        // A completed prompt may reappear verbatim later. Clear its occurrence lock
        // only after two nonempty frames without a pending menu, separated in time.
        if (!hasPendingMenu(lines) && lines.filter(line => line.trim()).length >= 2) {
          if (entry.absentSince === null) entry.absentSince = now()
          else if (entry.absentSince >= 0 && now() - entry.absentSince >= 1500) {
            await orca.storage.delete(storageKey)
            entry.absentSince = -1
          }
        } else entry.absentSince = null
        const message = '현재 화면에서 지원하는 번호 선택지를 찾지 못했습니다.'
        if (entry.state.message !== message) { entry.state.message = message; await publish() }
        return
      }
      entry.absentSince = null
      const choice = choose(menu, config)
      if (!choice) {
        if (entry.state.message !== '규칙에 맞는 항목이 하나로 정해지지 않아 대기 중입니다.') {
          entry.state.message = '규칙에 맞는 항목이 하나로 정해지지 않아 대기 중입니다.'; await publish()
        }
        return
      }
      const fingerprint = createHash('sha256').update(menu.context.replace(/\s+/g, '')).digest('hex')
      if (!active()) return
      if (await orca.storage.get(storageKey) === fingerprint) {
        const message = '현재 질문에는 이미 입력했습니다. 창이 닫히거나 새 질문이 나타나는지 확인 중입니다.'
        if (entry.state.message !== message) { entry.state.message = message; await publish() }
        return
      }
      const fresh = await read(config.session.terminalId)
      const current = parseMenu(fresh.lines)
      if (!active() || !current || current.context !== menu.context) return
      const beforeSend = await identity(entry)
      if (!active()) return
      if (!beforeSend.valid) { await stop(entry, '세션이 변경되어 중지했습니다.'); return }
      // Save before send: an ambiguous input result is never retried.
      await orca.storage.set(storageKey, fingerprint)
      if (!active()) return
      attemptId = randomUUID()
      history.add({ attemptId, createdAt: new Date().toISOString(), sessionKey: config.session.key,
        sessionTitle: config.session.title, choiceNumber: choice.number, choiceTitle: choice.text,
        ...selectionReason(lines, config), mode: config.mode, outcome: 'pending' })
      if (!active()) { history.mark(attemptId, 'cancelled'); return }
      sending = true
      const result = await orca.host.call('terminal.sendText', { terminalId: config.session.terminalId, text: choice.number, enter: true })
      history.mark(attemptId, result.accepted ? 'accepted' : 'rejected')
      orca.panels.post('pilot.historyChanged', { updated: true })
      if (!active()) return
      if (!result.accepted) { await stop(entry, '입력이 수락되지 않아 중지했습니다. 터미널을 확인하세요.'); return }
      entry.state.lastChoice = `${choice.number}번 · ${choice.text.slice(0, 160)}`
      entry.state.message = '선택을 입력했습니다. 다음 질문을 기다립니다.'; await publish()
    } catch (error) {
      if (attemptId) {
        try { history.mark(attemptId, sending ? 'unknown' : 'cancelled'); orca.panels.post('pilot.historyChanged', { updated: true }) }
        catch (historyError) { orca.log('선택 이력 결과 갱신 실패: ' + String(historyError)) }
      }
      if (active()) await stop(entry, `오류로 중지했습니다: ${error instanceof Error ? error.message : String(error)}`)
    } finally { entry.busy = false }
  }
  orca.panels.handle('pilot.get', snapshot)
  orca.panels.handle('pilot.history', query => history.page(query))
  orca.panels.handle('pilot.start', async (input: Config & { key: string }) => {
    const startEpoch = epoch
    if (!input || !['recommended', 'contains', 'first', 'second'].includes(input.mode) || typeof input.preferred !== 'string') throw new Error('선택 규칙을 확인하세요.')
    const session = (await list()).find(s => s.key === input.key)
    if (epoch !== startEpoch) throw new Error('중지 요청 이후 시작 요청이 취소되었습니다.')
    if (!session) throw new Error('현재 작업공간에서 세션을 다시 선택하세요.')
    if (input.mode === 'contains' && !input.preferred.trim()) throw new Error('찾을 문구를 입력하세요.')
    const old = entries.get(session.key)
    if (old) { old.generation++; old.state.enabled = false }
    entries.set(session.key, { generation: 0, busy: false, absentSince: null, state: {
      session, mode: input.mode, preferred: input.preferred.trim(), enabled: true, message: '번호 선택지를 기다립니다.', lastChoice: old?.state.lastChoice ?? ''
    } })
    await publish(); return snapshot()
  })
  orca.panels.handle('pilot.stop', async ({ key }) => {
    epoch++
    const entry = entries.get(key)
    if (entry) await stop(entry, '이 세션의 자동 선택을 중지했습니다.')
    return snapshot()
  })
  orca.commands.register('stop', async () => {
    epoch++
    for (const entry of entries.values()) { entry.generation++; entry.state.enabled = false; entry.state.message = '전체 자동 선택을 중지했습니다.' }
    await publish()
    return '모든 세션의 자동 선택을 중지했습니다.'
  })
  orca.events.on('agent.status.changed', async event => {
    await Promise.all([...entries.values()].filter(e => e.state.session.terminalId === event.terminalId).map(tick))
  })
  const timer = setInterval(() => {
    void Promise.all([...entries.values()].map(tick)).catch(error => orca.log(String(error)))
  }, 2000)
  timer.unref()
  dispose = () => { epoch++; clearInterval(timer); for (const e of entries.values()) { e.generation++; e.state.enabled = false }; history.close() }
}
export function deactivate(): void { dispose?.(); dispose = undefined }
