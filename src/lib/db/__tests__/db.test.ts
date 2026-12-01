import { mkdtempSync, rmSync, existsSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeDb, dbFileExists, getDataDir, getDb, getDbPath } from '../index'
import { migrate, migrations } from '../migrations'

let dir: string
const savedEnv = process.env.REMOVE_ME_DATA_DIR

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'remove-me-db-'))
  process.env.REMOVE_ME_DATA_DIR = dir
})

afterEach(() => {
  closeDb()
  rmSync(dir, { recursive: true, force: true })
  if (savedEnv === undefined) delete process.env.REMOVE_ME_DATA_DIR
  else process.env.REMOVE_ME_DATA_DIR = savedEnv
})

describe('data directory', () => {
  it('uses REMOVE_ME_DATA_DIR and the file name remove-me.db', () => {
    expect(getDataDir()).toBe(dir)
    expect(getDbPath()).toBe(join(dir, 'remove-me.db'))
  })

  it('defaults to ./data when the variable is unset', () => {
    delete process.env.REMOVE_ME_DATA_DIR
    expect(getDataDir()).toBe(join(process.cwd(), 'data'))
  })
})

describe('getDb', () => {
  it('does not create the file until first use', () => {
    expect(dbFileExists()).toBe(false)
    expect(existsSync(getDbPath())).toBe(false)
    getDb()
    expect(dbFileExists()).toBe(true)
  })

  it('creates a missing data directory', () => {
    process.env.REMOVE_ME_DATA_DIR = join(dir, 'nested', 'data')
    getDb()
    expect(existsSync(join(dir, 'nested', 'data', 'remove-me.db'))).toBe(true)
  })

  it('keeps the database file private to the owner', () => {
    getDb()
    expect(statSync(getDbPath()).mode & 0o077).toBe(0)
  })

  it('returns the same handle on every call and keeps it on globalThis', () => {
    const first = getDb()
    expect(getDb()).toBe(first)
    const slot = (globalThis as Record<symbol, unknown>)[Symbol.for('remove-me.db')]
    expect(slot).toBeTruthy()
  })

  it('turns foreign keys on and uses the DELETE journal mode', () => {
    const db = getDb()
    expect(db.get<{ foreign_keys: number }>('PRAGMA foreign_keys')?.foreign_keys).toBe(1)
    expect(db.get<{ journal_mode: string }>('PRAGMA journal_mode')?.journal_mode).toBe('delete')
  })

  it('opens the vault file with defensive settings: the schema is not trusted, and cannot be rewritten by SQL', () => {
    const db = getDb()
    expect(db.get('PRAGMA trusted_schema')).toEqual({ trusted_schema: 0 })

    // Defensive mode: with it off, `writable_schema` would let a statement rewrite a table's definition.
    db.exec('PRAGMA writable_schema = ON')
    expect(() => db.run("UPDATE sqlite_schema SET sql = 'CREATE TABLE settings (x)' WHERE name = 'settings'")).toThrow(
      /may not be modified/
    )
    db.exec('PRAGMA writable_schema = OFF')

    // And every time it is opened, not only the first.
    closeDb()
    expect(getDb().get('PRAGMA trusted_schema')).toEqual({ trusted_schema: 0 })
  })

  it('still does everything the app does under those settings', () => {
    const db = getDb()
    db.run("INSERT INTO settings (key, value, updated_at) VALUES ('probe', '1', 'now')")
    expect(db.get("SELECT value FROM settings WHERE key = 'probe'")).toEqual({ value: '1' })
    // A function in a query (not in the schema) is the app's own SQL, and stays allowed.
    expect(db.get("SELECT json_extract('{\"name\":\"x\"}', '$.name') AS name")).toEqual({ name: 'x' })
    expect(() => db.run("INSERT INTO vault_meta (id, kdf, kdf_params, salt, wrapped_dek, recovery_wrapped_dek, key_version, created_at) VALUES (2, 'k', '{}', 's', 'w', 'r', 1, 'now')")).toThrow()
  })

  it('reopens after closeDb and keeps the data', () => {
    getDb().run("INSERT INTO settings (key, value, updated_at) VALUES ('k', 'v', 'now')")
    closeDb()
    expect(getDb().get<{ value: string }>("SELECT value FROM settings WHERE key = 'k'")?.value).toBe('v')
  })

  it('opens a different file when the data directory changes', () => {
    getDb().run("INSERT INTO settings (key, value, updated_at) VALUES ('k', 'v', 'now')")
    const other = mkdtempSync(join(tmpdir(), 'remove-me-db-'))
    try {
      process.env.REMOVE_ME_DATA_DIR = other
      expect(getDb().get("SELECT value FROM settings WHERE key = 'k'")).toBeUndefined()
    } finally {
      closeDb()
      rmSync(other, { recursive: true, force: true })
    }
  })
})

describe('adapter', () => {
  it('runs, gets and lists rows with positional parameters', () => {
    const db = getDb()
    const result = db.run(
      'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)',
      'a',
      '1',
      'now'
    )
    expect(result.changes).toBe(1)
    db.run('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)', 'b', '2', 'now')
    expect(db.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', 'b')?.value).toBe('2')
    expect(db.all<{ key: string }>('SELECT key FROM settings ORDER BY key').map((r) => r.key)).toEqual([
      'a',
      'b',
    ])
    expect(db.get('SELECT value FROM settings WHERE key = ?', 'missing')).toBeUndefined()
  })

  it('commits a transaction and returns its result', () => {
    const db = getDb()
    const value = db.transaction(() => {
      db.run("INSERT INTO settings (key, value, updated_at) VALUES ('a', '1', 'now')")
      return 42
    })
    expect(value).toBe(42)
    expect(db.all('SELECT key FROM settings')).toHaveLength(1)
  })

  it('rolls a transaction back when the callback throws', () => {
    const db = getDb()
    expect(() =>
      db.transaction(() => {
        db.run("INSERT INTO settings (key, value, updated_at) VALUES ('a', '1', 'now')")
        throw new Error('boom')
      })
    ).toThrow('boom')
    expect(db.all('SELECT key FROM settings')).toHaveLength(0)
  })

  it('reports the original error when the rollback itself fails', () => {
    const db = getDb()
    expect(() =>
      db.transaction(() => {
        // Ends the transaction early, so the adapter's own ROLLBACK has nothing to undo.
        db.exec('ROLLBACK')
        throw new Error('the original problem')
      })
    ).toThrow('the original problem')
  })
})

describe('migrations', () => {
  it('brings a new database to the latest version', () => {
    const db = getDb()
    expect(db.get<{ user_version: number }>('PRAGMA user_version')?.user_version).toBe(
      migrations.length
    )
  })

  it('creates every table in the data model', () => {
    const names = getDb()
      .all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .map((r) => r.name)
    expect(names).toEqual([
      'brokers',
      'identifiers',
      'profiles',
      'request_events',
      'requests',
      'settings',
      'vault_meta',
    ])
  })

  it('applies only the migrations that are missing and is safe to repeat', () => {
    const raw = new DatabaseSync(':memory:')
    const steps = [
      'CREATE TABLE one (id INTEGER PRIMARY KEY)',
      'CREATE TABLE two (id INTEGER PRIMARY KEY)',
    ]
    expect(migrate(raw, steps.slice(0, 1))).toBe(1)
    expect(migrate(raw, steps)).toBe(2)
    expect(migrate(raw, steps)).toBe(2)
    const tables = raw
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map((r) => r.name)
    expect(tables).toEqual(['one', 'two'])
    raw.close()
  })

  it('leaves the version unchanged when a migration fails', () => {
    const raw = new DatabaseSync(':memory:')
    expect(() =>
      migrate(raw, ['CREATE TABLE one (id INTEGER PRIMARY KEY)', 'CREATE TABLE one (broken'])
    ).toThrow()
    expect(raw.prepare('PRAGMA user_version').get()?.user_version).toBe(1)
    raw.close()
  })

  it('adds the identifier order to a database made by the first version, keeping its rows', () => {
    const raw = new DatabaseSync(':memory:')
    raw.exec('PRAGMA foreign_keys = ON')
    expect(migrate(raw, migrations.slice(0, 1))).toBe(1)
    // What the first version stored for a profile: a name and one contact email.
    raw.exec(`
      INSERT INTO profiles (id, jurisdiction, sealed, onboarding_completed, created_at, updated_at)
        VALUES ('p1', 'AU-QLD', 's1.name', 1, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z');
      INSERT INTO identifiers (id, profile_id, kind, sealed, is_contact_mailbox, created_at, updated_at)
        VALUES ('i1', 'p1', 'email', 's1.email', 1, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z');
    `)

    expect(migrate(raw)).toBe(migrations.length)
    expect(raw.prepare('SELECT id, jurisdiction, sealed, onboarding_completed FROM profiles').all()).toEqual([
      { id: 'p1', jurisdiction: 'AU-QLD', sealed: 's1.name', onboarding_completed: 1 },
    ])
    expect(
      raw.prepare('SELECT id, profile_id, kind, sealed, is_contact_mailbox, position FROM identifiers').all()
    ).toEqual([{ id: 'i1', profile_id: 'p1', kind: 'email', sealed: 's1.email', is_contact_mailbox: 1, position: 0 }])
    raw.close()
  })

  it('adds the complaint dates to a database made by the second version, keeping its requests', () => {
    const raw = new DatabaseSync(':memory:')
    raw.exec('PRAGMA foreign_keys = ON')
    expect(migrate(raw, migrations.slice(0, 2))).toBe(2)
    raw.exec(`
      INSERT INTO profiles (id, jurisdiction, sealed, onboarding_completed, created_at, updated_at)
        VALUES ('p1', 'AU-QLD', 's1.name', 1, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z');
      INSERT INTO brokers (slug, source, data, content_hash, verify_status, created_at, updated_at)
        VALUES ('b1', 'registry', '{}', 'h', 'verified', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z');
      INSERT INTO requests (id, profile_id, broker_slug, kind, legal_basis, channel, status, ref_token,
          template_id, template_version, sealed, sent_at, due_at, created_at, updated_at)
        VALUES ('r1', 'p1', 'b1', 'access', 'APP 12', 'email', 'sent', 'RM-222222', 'au-app12', 1, 's1.letter',
          '2026-12-01', '2026-12-31', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z');
    `)

    expect(migrate(raw)).toBe(migrations.length)
    expect(
      raw.prepare('SELECT id, status, sealed, sent_at, due_at, complaint_sent_at, complaint_due_at FROM requests').all()
    ).toEqual([
      {
        id: 'r1',
        status: 'sent',
        sealed: 's1.letter',
        sent_at: '2026-12-01',
        due_at: '2026-12-31',
        complaint_sent_at: null,
        complaint_due_at: null,
      },
    ])
    raw.close()
  })

  it('reports the migration error when the rollback itself fails', () => {
    const raw = new DatabaseSync(':memory:')
    // The step ends the transaction itself, so the ROLLBACK after its failure fails too.
    expect(() => migrate(raw, ['CREATE TABLE one (id INTEGER PRIMARY KEY); COMMIT; SELECT * FROM missing_table'])).toThrow(
      /missing_table/
    )
    raw.close()
  })

  it('refuses a database written by a newer version of the app', () => {
    const raw = new DatabaseSync(':memory:')
    raw.exec('PRAGMA user_version = 99')
    expect(() => migrate(raw, ['CREATE TABLE one (id INTEGER PRIMARY KEY)'])).toThrow(/newer/)
    raw.close()
  })
})

describe('schema rules', () => {
  const now = '2026-12-01T00:00:00.000Z'

  function seedProfile(id = 'p1') {
    getDb().run(
      'INSERT INTO profiles (id, jurisdiction, sealed, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      id,
      'AU-QLD',
      'sealed',
      now,
      now
    )
  }

  it('allows only one vault_meta row', () => {
    const db = getDb()
    const insert = () =>
      db.run(
        `INSERT INTO vault_meta (id, kdf, kdf_params, salt, wrapped_dek, recovery_wrapped_dek, key_version, created_at)
         VALUES (?, 'scrypt', '{}', 's', 'w', 'r', 1, ?)`,
        1,
        now
      )
    insert()
    expect(insert).toThrow()
    expect(() =>
      db.run(
        `INSERT INTO vault_meta (id, kdf, kdf_params, salt, wrapped_dek, recovery_wrapped_dek, key_version, created_at)
         VALUES (2, 'scrypt', '{}', 's', 'w', 'r', 1, ?)`,
        now
      )
    ).toThrow()
  })

  it('enforces the identifier foreign key and kinds, and cascades on profile delete', () => {
    const db = getDb()
    const insert = (id: string, profileId: string, kind: string) =>
      db.run(
        'INSERT INTO identifiers (id, profile_id, kind, sealed, is_contact_mailbox, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)',
        id,
        profileId,
        kind,
        'sealed',
        now,
        now
      )
    expect(() => insert('i0', 'nobody', 'email')).toThrow()
    seedProfile()
    insert('i1', 'p1', 'email')
    expect(() => insert('i2', 'p1', 'fax')).toThrow()
    db.run('DELETE FROM profiles WHERE id = ?', 'p1')
    expect(db.all('SELECT id FROM identifiers')).toHaveLength(0)
  })

  it('accepts only the documented request states and unique reference codes', () => {
    const db = getDb()
    seedProfile()
    db.run(
      "INSERT INTO brokers (slug, source, data, content_hash, verify_status, created_at, updated_at) VALUES ('b1', 'registry', '{}', 'h', 'verified', ?, ?)",
      now,
      now
    )
    const insert = (id: string, status: string, ref: string) =>
      db.run(
        `INSERT INTO requests (id, profile_id, broker_slug, kind, legal_basis, channel, status, ref_token,
           template_id, template_version, sealed, created_at, updated_at)
         VALUES (?, 'p1', 'b1', 'stop_marketing', 'APP 7', 'post', ?, ?, 'au-app7', 1, 'sealed', ?, ?)`,
        id,
        status,
        ref,
        now,
        now
      )
    insert('r1', 'draft', 'RM-AAAAAA')
    expect(() => insert('r2', 'deleted', 'RM-BBBBBB')).toThrow()
    expect(() => insert('r3', 'draft', 'RM-AAAAAA')).toThrow()
  })

  it('keeps request events append-only', () => {
    const db = getDb()
    seedProfile()
    db.run(
      "INSERT INTO brokers (slug, source, data, content_hash, verify_status, created_at, updated_at) VALUES ('b1', 'registry', '{}', 'h', 'verified', ?, ?)",
      now,
      now
    )
    db.run(
      `INSERT INTO requests (id, profile_id, broker_slug, kind, legal_basis, channel, status, ref_token,
         template_id, template_version, sealed, created_at, updated_at)
       VALUES ('r1', 'p1', 'b1', 'stop_marketing', 'APP 7', 'post', 'draft', 'RM-AAAAAA', 'au-app7', 1, 'sealed', ?, ?)`,
      now,
      now
    )
    db.run(
      "INSERT INTO request_events (id, request_id, type, occurred_at, created_at) VALUES ('e1', 'r1', 'created', ?, ?)",
      now,
      now
    )
    expect(() => db.run("UPDATE request_events SET type = 'edited' WHERE id = 'e1'")).toThrow(
      /append-only/
    )
  })
})
