import type { Config } from './protocol'
export function selectionReason(lines: string[], config: Config) {
  const tail = lines.slice(-80)
  let start = -1
  for (let i = 0; i < tail.length; i++) if (/^\s*(?:Reason|이유)\s*[:：]/i.test(tail[i])) start = i
  if (start >= 0) {
    const reason = tail[start].replace(/^\s*(?:Reason|이유)\s*[:：]\s*/i, '').trim()
    if (reason) return { reason, reasonSource: 'screen' as const }
  }
  const reason = config.mode === 'recommended' ? '권장·추천 표시가 있는 유일한 항목을 선택했습니다.'
    : config.mode === 'contains' ? `지정 문구 “${config.preferred}”가 포함된 유일한 항목을 선택했습니다.`
    : `사용자가 지정한 고정 ${config.mode === 'first' ? '1' : '2'}번 규칙을 적용했습니다.`
  return { reason, reasonSource: 'rule' as const }
}
