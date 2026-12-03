import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, chmodSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'
import type { HistoryItem, HistoryPage, HistoryQuery, Outcome } from './protocol'

export function historyPath() {
  const root = process.platform === 'darwin' ? join(homedir(), 'Library', 'Application Support')
    : process.platform === 'win32' ? process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local')
    : process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share')
  return join(root, 'Choice Pilot', 'history.sqlite')
}
export class History {
  private db?: DatabaseSync
  private path: string
  constructor(path = historyPath()) { this.path = path }
  private open() {
    if (this.db) return this.db
    if (this.path !== ':memory:') mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 })
    const db = new DatabaseSync(this.path)
    if (this.path !== ':memory:') chmodSync(this.path, 0o600)
    db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS choice_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT, attemptId TEXT NOT NULL UNIQUE,
        createdAt TEXT NOT NULL, sessionKey TEXT NOT NULL, sessionTitle TEXT NOT NULL,
        choiceNumber TEXT NOT NULL, choiceTitle TEXT NOT NULL, reason TEXT NOT NULL,
        reasonSource TEXT NOT NULL, mode TEXT NOT NULL, outcome TEXT NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS history_session_id ON choice_history(sessionKey, id DESC);`)
    this.db = db
    return db
  }
  add(item: Omit<HistoryItem, 'id'>) {
    const result = this.open().prepare(`INSERT INTO choice_history
      (attemptId,createdAt,sessionKey,sessionTitle,choiceNumber,choiceTitle,reason,reasonSource,mode,outcome)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).run(item.attemptId, item.createdAt, item.sessionKey, item.sessionTitle,
      item.choiceNumber, item.choiceTitle, item.reason, item.reasonSource, item.mode, item.outcome)
    return Number(result.lastInsertRowid)
  }
  mark(attemptId: string, outcome: Outcome) {
    this.open().prepare('UPDATE choice_history SET outcome=? WHERE attemptId=?').run(outcome, attemptId)
  }
  page(query: HistoryQuery): HistoryPage {
    if (!query || !Number.isSafeInteger(query.page) || query.page < 1 || query.page > 100000000
      || (query.anchor !== undefined && (!Number.isSafeInteger(query.anchor) || query.anchor < 0))
      || (query.sessionKey !== undefined && typeof query.sessionKey !== 'string')) throw new Error('이력 조회 조건을 확인하세요.')
    const db = this.open()
    const anchor = query.anchor ?? Number(db.prepare('SELECT COALESCE(MAX(id),0) AS n FROM choice_history').get()!.n)
    const filter = query.sessionKey ? ' AND sessionKey=?' : ''
    const params = query.sessionKey ? [anchor, query.sessionKey] : [anchor]
    const total = Number(db.prepare('SELECT COUNT(*) AS n FROM choice_history WHERE id<=?' + filter).get(...params)!.n)
    const pageSize = 20, page = Math.min(query.page, Math.max(1, Math.ceil(total / pageSize)))
    const items = db.prepare('SELECT * FROM choice_history WHERE id<=?' + filter + ' ORDER BY id DESC LIMIT ? OFFSET ?')
      .all(...params, pageSize, (page - 1) * pageSize) as unknown as HistoryItem[]
    return { items, page, pageSize, total, anchor }
  }
  close() { this.db?.close(); this.db = undefined }
}
