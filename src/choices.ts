import type { Config } from './protocol'
export type Menu = { context: string; options: { number: string; text: string }[] }
const cue = /[?？]|선택|고르|choose|select|press|enter|입력|화살표|esc|↑|↓/i
const blocked = /(?:automatic\s+(?:review|approval)|auto[- ]review|자동\s*(?:검토|승인)).{0,80}(?:denied|rejected|거절|차단)|(?:denied|rejected|거절|차단).{0,80}(?:automatic\s+review|자동\s*검토)|trust (?:this|the) (?:folder|workspace)|폴더.{0,20}신뢰/i
const optionLine = /^[❯›>●○\s]*(?:([1-9])\s*[.):]|\[([1-9])\])\s+(.+)$/
export function hasPendingMenu(lines: string[]): boolean {
  const tail = lines.filter(line => line.trim()).slice(-5)
  return tail.some(line => /press\s+(?:enter|return).*confirm|번호.{0,15}(?:선택|입력)|선택.{0,15}(?:입력|확인)/i.test(line))
    && tail.some(line => optionLine.test(line.trimEnd()))
}
export function parseMenu(lines: string[]): Menu | null {
  const tail = lines.slice(-2000).map(line => line.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/^\s*[│┃] ?/, '').trimEnd())
  while (tail.length && !tail.at(-1)?.trim()) tail.pop()
  const options: Menu['options'] = []
  let first = -1, last = -1
  for (let i = tail.length - 1; i >= 0; i--) {
    const match = tail[i].match(optionLine)
    if (match && (match[1] || match[2]) === '1') { first = i; break }
  }
  if (first < 0) return null
  let numberColumn = 0
  for (let i = first; i < tail.length; i++) {
    const match = tail[i].match(optionLine)
    if (!match) {
      if (!tail[i].trim()) continue
      if (/^\s*(?:press|enter|esc|select|choose|번호|선택|입력|확인|↑|↓)/i.test(tail[i])) break
      const indent = tail[i].length - tail[i].trimStart().length
      if (options.length && indent > numberColumn) {
        options.at(-1)!.text += ' ' + tail[i].trim(); last = i; continue
      }
      return null
    }
    const number = match[1] || match[2]
    if (number !== String(options.length + 1)) return null
    numberColumn = tail[i].search(/[1-9]/)
    options.push({ number, text: match[3].trim() }); last = i
  }
  if (options.length < 2 || first < 0) return null
  const after = tail.slice(last + 1).filter(line => line.trim())
  if (after.length > 3 || after.some(line => !cue.test(line))) return null
  let contextStart = Math.max(0, first - 3)
  for (let i = first - 1; i >= 0; i--) {
    if (/^\s*(?:Would you like to|Do you want to|Choose\b|Select\b|How should\b|어떻게|무엇을)/i.test(tail[i])) { contextStart = i; break }
  }
  const context = tail.slice(contextStart).join('\n')
  const prompt = [...tail.slice(Math.max(0, first - 3), first), ...after].join('\n')
  if (!cue.test(prompt) || blocked.test(tail.join('\n'))) return null
  return { context, options }
}
export function choose(menu: Menu, config: Config) {
  const matches = menu.options.filter(option => {
    if (config.mode === 'first') return option.number === '1'
    if (config.mode === 'second') return option.number === '2'
    if (config.mode === 'contains') return !!config.preferred.trim() && option.text.toLocaleLowerCase().includes(config.preferred.trim().toLocaleLowerCase())
    return /(?:\(\s*(?:recommended|권장|추천)\s*\)|\[\s*(?:recommended|권장|추천)\s*\])/i.test(option.text)
  })
  return matches.length === 1 ? matches[0] : null
}
