import { assert, test } from 'orca/testing'
import { parseMenu, choose } from './choices'
const config = { mode: 'recommended' as const, preferred: '' }
test('selects Korean/English recommendation at its actual number', () => {
  for (const marker of ['(권장)', '(추천)', '(Recommended)']) {
    const menu = parseMenu(['Choose an option?', '❯ 1. Stop', `  2. Continue ${marker}`, 'Enter to select'])!
    assert.equal(choose(menu, config)?.number, '2')
  }
})
test('ambiguous and missing preferences wait; other rules work', () => {
  const menu = parseMenu(['Choose?', '1) A (권장)', '2) B (추천)'])!
  assert.equal(choose(menu, config), null)
  assert.equal(choose(menu, { ...config, mode: 'contains', preferred: '' }), null)
  assert.equal(choose(menu, { ...config, mode: 'second' })?.number, '2')
  assert.equal(choose(menu, { ...config, mode: 'contains', preferred: 'B' })?.number, '2')
})
test('logs, old menus, permission requests and malformed lists never trigger', () => {
  for (const lines of [
    ['Steps', '1. Build', '2. Test'], ['Choose?', '1. A', '2. B', 'Done', '$'],
    ['Allow command? Permission required', '1. Yes', '2. No'], ['Choose?', '1. A', '3. B'],
    ['Choose?', '1. A'], ['Choose?', '1. A', 'output in between', '2. B']
  ]) assert.equal(parseMenu(lines), null)
})
