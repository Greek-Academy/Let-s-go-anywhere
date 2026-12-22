import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  readdirSync,
  statSync,
  unlinkSync,
} from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { resolve } from 'node:path'
import { LOCATION_CACHE_TTL } from './service.mjs'

/** Shared by local worktrees; SQLite atomically limits requests across Node processes. */
export function locationDiskCache(directory) {
  const path = (key) => resolve(directory, `${createHash('sha256').update(key).digest('hex')}.json`)
  let database
  const db = () => {
    if (!database) {
      mkdirSync(directory, { recursive: true })
      database = new DatabaseSync(resolve(directory, 'rate-limit.sqlite'))
      database.exec(
        'PRAGMA busy_timeout = 2000; CREATE TABLE IF NOT EXISTS gate (id INTEGER PRIMARY KEY, lease TEXT NOT NULL, next_at INTEGER NOT NULL)',
      )
    }
    return database
  }
  return {
    reserve(now) {
      const lease = randomUUID()
      const row = db()
        .prepare(
          `INSERT INTO gate (id, lease, next_at) VALUES (1, ?, ?)
        ON CONFLICT(id) DO UPDATE SET lease=excluded.lease, next_at=excluded.next_at
        WHERE gate.next_at <= ? RETURNING lease`,
        )
        .get(lease, now + 20000, now)
      return row?.lease ?? null
    },
    release(lease, now) {
      db()
        .prepare('UPDATE gate SET next_at = ? WHERE id = 1 AND lease = ?')
        .run(now + 1100, lease)
    },
    get(key) {
      try {
        return JSON.parse(readFileSync(path(key), 'utf8'))
      } catch {
        return null
      }
    },
    set(key, value) {
      mkdirSync(directory, { recursive: true })
      const file = path(key)
      writeFileSync(file + '.tmp', JSON.stringify(value), { mode: 0o600 })
      renameSync(file + '.tmp', file)
      const files = readdirSync(directory)
        .filter((name) => /^[a-f0-9]{64}\.json$/.test(name))
        .map((name) => ({ name, time: statSync(resolve(directory, name)).mtimeMs }))
        .sort((a, b) => b.time - a.time)
      for (const [index, entry] of files.entries())
        if (index >= 500 || entry.time < Date.now() - LOCATION_CACHE_TTL) {
          try {
            unlinkSync(resolve(directory, entry.name))
          } catch {
            /* Another worktree may prune it first. */
          }
        }
    },
  }
}
