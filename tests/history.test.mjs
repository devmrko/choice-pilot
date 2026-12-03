import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { History } from '../src/history.ts'
import { selectionReason } from '../src/reason.ts'
const item = (n, sessionKey = 'a') => ({ attemptId: 'attempt-' + n, createdAt: '2026-12-03T00:00:00Z',
  sessionKey, sessionTitle: 'Session ' + sessionKey, choiceNumber: '2', choiceTitle: 'Continue ' + n,
  reason: 'Reason summary', reasonSource: 'screen', mode: 'recommended', outcome: 'pending' })
test('SQLite keeps more than 200 entries across reopen and paginates every row once', () => {
  const dir = mkdtempSync(join(tmpdir(), 'choice-pilot-test-')), path = join(dir, 'history.sqlite')
  let db = new History(path)
  try {
    for (let i = 1; i <= 205; i++) db.add(item(i))
    db.mark('attempt-205', 'accepted'); db.close(); db = new History(path)
    const first = db.page({ page: 1 })
    assert.equal(first.total, 205); assert.equal(first.items.length, 20)
    assert.equal(first.items[0].outcome, 'accepted'); assert.equal(first.items[0].reason, 'Reason summary')
    // A stable anchor prevents inserts from shifting page boundaries.
    db.add(item(206))
    const ids = []
    for (let page = 1; page <= 11; page++) ids.push(...db.page({ page, anchor: first.anchor }).items.map(row => row.id))
    assert.equal(ids.length, 205); assert.equal(new Set(ids).size, 205)
    assert.equal(ids[0], 205); assert.equal(ids.at(-1), 1)
    assert.equal(db.page({ page: 1 }).total, 206)
    assert.equal(db.page({ page: 999 }).page, 11)
  } finally { db.close(); rmSync(dir, { recursive: true }) }
})
test('session filtering, invalid queries and SQL metacharacters remain data', () => {
  const db = new History(':memory:')
  try {
    db.add(item(1, 'a')); db.add(item(2, 'b')); db.add(item(3, "' OR 1=1 --"))
    assert.equal(db.page({ page: 1, sessionKey: 'a' }).total, 1)
    assert.equal(db.page({ page: 1, sessionKey: "' OR 1=1 --" }).total, 1)
    assert.deepEqual(db.page({ page: 1, sessionKey: 'none' }).items, [])
    for (const page of [-1, 0, 1.5, NaN]) assert.throws(() => db.page({ page }))
    db.mark('attempt-2', 'unknown')
    assert.equal(db.page({ page: 1, sessionKey: 'b' }).items[0].outcome, 'unknown')
  } finally { db.close() }
})
test('screen Reason is kept without command details; otherwise a concise rule reason is used', () => {
  const config = { mode: 'recommended', preferred: '' }
  assert.deepEqual(selectionReason(['Reason: Verify the selected records.', 'command --secret=not-to-store'], config),
    { reason: 'Verify the selected records.', reasonSource: 'screen' })
  assert.equal(selectionReason(['Choose?'], config).reasonSource, 'rule')
})
