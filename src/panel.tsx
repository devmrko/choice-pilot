import { atom, Badge, Button, Heading, Input, List, ListItem, on, plugin, read, Row, Select, set, Stack, Text, type PanelContext } from 'orca'
import type { HistoryPage, Mode, Outcome, Session, Snapshot, State } from './protocol'
const sessions = atom<Session[]>([]), states = atom<State[]>([])
const selected = atom<Session | null>('session', null), mode = atom<Mode>('mode', 'recommended'), preferred = atom('preferred', '')
const error = atom(''), pending = atom(false)
const historyView = atom(false), historyFilter = atom(''), history = atom<HistoryPage | null>(null), historyBusy = atom(false)
let historyVersion = 0
let refreshVersion = 0
const outcomes: Record<Outcome, string> = { pending: '결과 미확인', accepted: '입력 수락', rejected: '입력 거절', unknown: '결과 불명', cancelled: '전송 취소' }
async function loadHistory(page = 1, reset = false) {
  const version = ++historyVersion
  set(historyBusy, true); set(error, '')
  try {
    const filter = read(historyFilter), anchor = read(history)?.anchor
    const result = await plugin.request('pilot.history', { page, ...(filter ? { sessionKey: filter } : {}), ...(!reset && anchor !== undefined ? { anchor } : {}) })
    if (version === historyVersion) set(history, result)
  } catch (e) { if (version === historyVersion) set(error, String(e)) }
  finally { if (version === historyVersion) set(historyBusy, false) }
}
async function openHistory(key = '') {
  set(historyFilter, key); set(history, null); set(historyView, true)
  await loadHistory(1, true)
}
function apply(result: Snapshot) { set(states, result.states); set(sessions, result.sessions) }
function selectSession(session: Session) {
  const state = read(states).find(s => s.session.key === session.key)
  set(selected, session); set(mode, state?.mode ?? 'recommended'); set(preferred, state?.preferred ?? ''); set(error, '')
}
async function refresh() {
  const version = ++refreshVersion
  try {
    const result = await plugin.request('pilot.get')
    if (version === refreshVersion) apply(result)
  } catch (e) { if (version === refreshVersion) set(error, String(e)) }
}
async function act(start: boolean) {
  const key = read(selected)?.key
  if (!key) return
  set(pending, true); set(error, '')
  try {
    apply(start ? await plugin.request('pilot.start', { key, mode: read(mode), preferred: read(preferred) }) : await plugin.request('pilot.stop', { key }))
  } catch (e) { set(error, String(e)) } finally { set(pending, false) }
}
export function setup(ctx: PanelContext) {
  ctx.subscriptions.push(plugin.on('pilot.changed', value => set(states, value.states)))
  ctx.subscriptions.push(on('workspace.changed', ({ context }) => {
    const choice = read(selected)
    if (context?.workspaceId && choice && context.workspaceId !== choice.workspaceId) set(selected, null)
    void refresh()
  }))
  void refresh()
}
export default function Panel() {
  const choice = read(selected), key = choice?.key, allStates = read(states)
  const current = allStates.find(s => s.session.key === key)
  const session = read(sessions).find(s => s.key === key) ?? current?.session ?? choice
  const running = current?.enabled ?? false, locked = running || read(pending)
  const count = allStates.filter(s => s.enabled).length
  if (read(historyView)) {
    const data = read(history), busy = read(historyBusy), totalPages = Math.max(1, Math.ceil((data?.total ?? 0) / 20))
    return <Stack gap="md">
      <Button variant="ghost" onPress={() => { historyVersion++; set(historyView, false); set(error, '') }}>돌아가기</Button>
      <Row justify="between"><Heading>선택 이력</Heading><Badge>{data?.total ?? 0}건</Badge></Row>
      <Text muted size="xs">{read(historyFilter) ? '이 세션' : '전체 세션'} · 페이지당 20건</Text>
      <Row gap="xs"><Button variant="ghost" disabled={busy} onPress={() => loadHistory(1, true)}>최신 이력</Button>{read(historyFilter) && <Button variant="ghost" disabled={busy} onPress={() => openHistory()}>전체 세션 보기</Button>}</Row>
      {read(error) && <Text>{read(error)}</Text>}
      {!data?.items.length && !busy && <Text>저장된 선택 이력이 없습니다.</Text>}
      {data?.items.map(item => <Stack key={String(item.id)} gap="xs">
        <Row justify="between"><Text>{`${item.choiceNumber}번 · ${item.choiceTitle}`}</Text><Badge tone={item.outcome === 'accepted' ? 'success' : 'warning'}>{outcomes[item.outcome]}</Badge></Row>
        <Text muted size="xs">{new Date(item.createdAt).toLocaleString()} · {item.sessionTitle}</Text>
        <Text>{`${item.reasonSource === 'screen' ? 'Reason' : '규칙'}: ${item.reason}`}</Text>
        {!read(historyFilter) && <Button variant="ghost" onPress={() => openHistory(item.sessionKey)}>이 세션만 보기</Button>}
      </Stack>)}
      <Row justify="between"><Button disabled={busy || !data || data.page <= 1} onPress={() => loadHistory((data?.page ?? 1) - 1)}>이전</Button><Text>{data?.page ?? 1} / {totalPages}</Text><Button disabled={busy || !data || data.page >= totalPages} onPress={() => loadHistory((data?.page ?? 1) + 1)}>다음</Button></Row>
      <Text muted size="xs">입력 수락은 터미널의 입력 접수 결과이며 작업의 실행 성공을 뜻하지 않습니다.</Text>
    </Stack>
  }
  if (!key || !session) {
    const visible = [...read(sessions)]
    for (const state of allStates) if (state.enabled && !visible.some(s => s.key === state.session.key)) visible.push(state.session)
    return <Stack gap="md">
      <Row justify="between"><Heading>자동 선택</Heading><Badge tone={count ? 'accent' : 'neutral'}>{count}개 실행 중</Badge></Row>
      <Text muted size="xs">세션을 선택해 규칙과 실행 상태를 설정하세요.</Text>
      <List label="세션 목록">{visible.map(s => {
        const enabled = allStates.find(state => state.session.key === s.key)?.enabled
        return <ListItem key={s.key} title={s.title} description={`${enabled ? '실행 중' : '중지'} · ${s.sessionId ? '에이전트 세션' : '일반 터미널'}`} icon={enabled ? 'play' : 'pause'} onPress={() => selectSession(s)} />
      })}</List>
      {!visible.length && <Text>현재 작업공간에 제어할 터미널 세션이 없습니다.</Text>}
      <Button variant="ghost" onPress={refresh}>목록 새로고침</Button>
      <Button variant="ghost" onPress={() => openHistory()}>선택 이력</Button>
      {read(error) && <Text>{read(error)}</Text>}
    </Stack>
  }
  return <Stack gap="md">
    <Button variant="ghost" onPress={() => set(selected, null)}>세션 목록으로</Button>
    <Row justify="between"><Heading>세션 자동 선택</Heading><Badge tone={running ? 'accent' : 'neutral'}>{running ? '실행 중' : '중지'}</Badge></Row>
    <Text>{session.title}</Text>
    <Text muted size="xs">{session.sessionId ? `세션 ${session.sessionId.slice(0, 12)}` : '일반 터미널 · 에이전트가 시작되면 자동 중지'}</Text>
    <Select label="선택 규칙" value={read(mode)} disabled={locked} onChange={v => set(mode, v as Mode)} options={[
      { value: 'recommended', label: '권장·추천 항목' }, { value: 'contains', label: '문구가 포함된 항목' },
      { value: 'first', label: '항상 1번' }, { value: 'second', label: '항상 2번' }
    ]} />
    {read(mode) === 'contains' && <Input label="찾을 문구" value={read(preferred)} disabled={locked} onChange={v => set(preferred, v)} placeholder="예: 계속 진행" />}
    <Button disabled={read(pending)} onPress={() => act(!running)}>{running ? '이 세션 중지' : '이 세션 자동 선택 시작'}</Button>
    <Button variant="ghost" onPress={() => openHistory(key)}>이 세션 선택 이력</Button>
    <Text>{read(error) || current?.message || '이 세션에 적용할 규칙을 정하세요.'}</Text>
    {current?.lastChoice && <Text>최근 선택: {current.lastChoice}</Text>}
    <Text muted size="xs">세션별로 독립 실행합니다. 항목이 하나로 정해지면 번호와 Enter를 입력합니다. 실행 권한 승인은 에이전트의 Auto 설정을 사용하세요.</Text>
  </Stack>
}
