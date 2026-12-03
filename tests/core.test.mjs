import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseMenu, choose } from '../src/choices.ts'
const config = { terminalId: 'demo', mode: 'recommended', preferred: '' }
test('selects the recommended option, including changed recommendation numbers', () => {
  for (const [lines, expected] of [
    [['Choose?', '1. Stop', '2. Continue (Recommended)'], '2'],
    [['고르세요?', '1) 계속 (권장)', '2) 중지'], '1'],
    [['Select?', '[1] A', '[2] B (추천)'], '2']
  ]) assert.equal(choose(parseMenu(lines), config)?.number, expected)
  assert.ok(parseMenu(['How should this continue?', '1. Continue', '2. Cancel', 'Select a number:']))
})
test('only the latest complete menu is considered', () => {
  const menu = parseMenu(['1. Old log', '3. Old log', 'Finished', 'Choose?', '1. A', '2. B (Recommended)'])
  assert.equal(choose(menu, config)?.number, '2')
})
test('different commands with the same last three lines remain different questions', () => {
  const frame = command => ['Would you like to run the following command?', 'Reason: Check progress.',
    '$ python script.py', command, 'finally:', '  close()', 'PY', '1. Yes, proceed', '2. No', 'Press enter to confirm']
  assert.notEqual(parseMenu(frame('check_a()')).context, parseMenu(frame('check_b()')).context)
})
test('wrapped numbered entries in a rendered approval screen are recognized', () => {
  const menu = parseMenu(['Would you like to run the following command?', 'Environment: local',
    'Reason: Check the demo.', '$ demo-command', '› 1. Yes, proceed (y)',
    "  2. Yes, and don't ask again for commands that start with `demo-command",
    '     --long-argument` (p)', '  3. No, and tell the agent what to do differently (esc)',
    '  Press enter to confirm or esc to cancel'])
  assert.equal(choose(menu, { ...config, mode: 'first' })?.number, '1')
  assert.match(menu.options[1].text, /--long-argument/)
})
test('ambiguous choices wait and text matching must identify one option', () => {
  const menu = parseMenu(['Choose?', '1. A (권장)', '2. B (추천)'])
  assert.equal(choose(menu, config), null)
  assert.equal(choose(menu, { ...config, mode: 'contains', preferred: '' }), null)
  assert.equal(choose(menu, { ...config, mode: 'contains', preferred: 'B' })?.number, '2')
  assert.equal(choose(menu, { ...config, mode: 'first' })?.number, '1')
  assert.equal(choose(menu, { ...config, mode: 'second' })?.number, '2')
  assert.equal(choose(parseMenu(['Choose?', '1. A (not recommended)', '2. B (Recommended)']), config)?.number, '2')
})
test('logs, previous menus, permissions and malformed lists are ignored', () => {
  for (const lines of [
    ['Steps', '1. Build', '2. Test'], ['Steps', '1. Enter home', '2. Select food'], ['Choose?', '1. A', '2. B', 'Done', '$'],
    ['Trust this folder?', '1. Yes', '2. No'],
    ['Automatic approval denied', '1. Retry', '2. Continue'],
    ['Choose?', '1. A', '3. B'], ['Choose?', '1. A'],
    ['Choose?', '1. A', 'Unexpected output', '2. B']
  ]) assert.equal(parseMenu(lines), null)
})
