/**
 * Restoring a backup: the one place a file comes into the app. The upload
 * is treated as hostile. Whatever is wrong with it, nothing may be left in
 * the data directory, and a vault that exists is never touched.
 */
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { forProfile } from '@/lib/profile/scope'
import { listBrokers } from '@/lib/registry'
import { markSent, prepareRequest } from '@/lib/requests/prepare'
import { createVault, lockVault, openSealed, seal, unlockVault, vaultExists } from '@/lib/vault/core'
import { DEFAULT_SCRYPT_PARAMS } from '@/lib/vault/kdf'
import { openBackup } from '../backup'
import { closeDb, deleteDatabaseFiles, getDb, getDbPath } from '../index'
import { migrate, migrations } from '../migrations'
import { FULL_PROFILE } from '../repositories/__tests__/helpers'
import { listProfileDetails } from '../repositories/identifiers'
import { createProfile, getFirstProfile } from '../repositories/profiles'
import { listRequestEvents } from '../repositories/request-events'
import { getRequest, listRequestSummaries } from '../repositories/requests'
import { RESTORE_MAX_BYTES, restoreBackup, streamChunks } from '../restore'

const PASSPHRASE = 'correct horse battery staple'
const FAST = { kdfParams: { N: 2 ** 14, r: 8, p: 1 } }
const PERSONA = { firstName: 'Zebediah', lastName: 'Quartermaine' }

let dir: string
let scratch: string
const savedDir = process.env.REMOVE_ME_DATA_DIR

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'remove-me-restore-'))
  scratch = mkdtempSync(join(tmpdir(), 'remove-me-restore-scratch-'))
  process.env.REMOVE_ME_DATA_DIR = dir
})

afterEach(() => {
  lockVault()
  closeDb()
  rmSync(dir, { recursive: true, force: true })
  rmSync(scratch, { recursive: true, force: true })
  if (savedDir === undefined) delete process.env.REMOVE_ME_DATA_DIR
  else process.env.REMOVE_ME_DATA_DIR = savedDir
})

/** An upload, in pieces as a browser sends it. */
async function* upload(bytes: Uint8Array, pieceSize = 64 * 1024): AsyncGenerator<Uint8Array> {
  for (let offset = 0; offset < bytes.byteLength; offset += pieceSize) {
    yield bytes.subarray(offset, offset + pieceSize)
  }
}

interface MadeVault {
  backup: Buffer
  recoveryKey: string
  sealed: string
}

/** Makes a vault with one sealed row, takes its backup, then deletes everything. */
async function backupOfAVault(): Promise<MadeVault> {
  const { recoveryKey } = await createVault(PASSPHRASE, FAST)
  const sealed = await seal('settings', 'probe', PERSONA)
  getDb().run("INSERT INTO settings (key, sealed, updated_at) VALUES ('probe', ?, 'now')", sealed)
  const chunks: Uint8Array[] = []
  for await (const chunk of streamChunks(openBackup().stream)) chunks.push(chunk)
  lockVault()
  deleteDatabaseFiles()
  return { backup: Buffer.concat(chunks), recoveryKey, sealed }
}

/** A copy of `backup` as a file that a test may change before uploading it. */
function editable(backup: Buffer, change: (db: DatabaseSync) => void): Buffer {
  const path = join(scratch, `edit-${Math.random().toString(16).slice(2)}.db`)
  writeFileSync(path, backup)
  const db = new DatabaseSync(path)
  try {
    change(db)
  } finally {
    db.close()
  }
  return readFileSync(path)
}

function nothingWritten() {
  expect(readdirSync(dir)).toEqual([])
  expect(existsSync(getDbPath())).toBe(false)
}

describe('restoreBackup: a good backup', () => {
  it('becomes the vault, private to the owner, and opens with the passphrase it was made under', async () => {
    const made = await backupOfAVault()
    nothingWritten()

    expect(await restoreBackup(upload(made.backup))).toEqual({ ok: true })

    expect(readdirSync(dir)).toEqual(['remove-me.db'])
    expect(statSync(getDbPath()).mode & 0o777).toBe(0o600)
    expect(vaultExists()).toBe(true)
    // The restored file is opened like any vault file: its schema is not
    // trusted, and SQL cannot rewrite it.
    expect(getDb().get('PRAGMA trusted_schema')).toEqual({ trusted_schema: 0 })
    getDb().exec('PRAGMA writable_schema = ON')
    expect(() => getDb().run("UPDATE sqlite_schema SET sql = 'CREATE TABLE settings (x)' WHERE name = 'settings'")).toThrow(
      /may not be modified/
    )
    getDb().exec('PRAGMA writable_schema = OFF')

    expect(await unlockVault({ passphrase: 'not the passphrase at all' })).toBeNull()
    expect(await unlockVault({ passphrase: PASSPHRASE })).not.toBeNull()
    expect(await openSealed('settings', 'probe', made.sealed)).toEqual(PERSONA)
    lockVault()
    expect(await unlockVault({ recoveryKey: made.recoveryKey })).not.toBeNull()
  })

  it('leaves the vault locked: restoring unlocks nothing', async () => {
    const made = await backupOfAVault()
    await restoreBackup(upload(made.backup))
    await expect(openSealed('settings', 'probe', made.sealed)).rejects.toThrow(/locked/i)
  })

  it('accepts a backup of an earlier schema version and brings it up to date when it is opened', async () => {
    const made = await backupOfAVault()
    writeFileSync(join(scratch, 'current.db'), made.backup)

    for (let version = 1; version < migrations.length; version += 1) {
      const path = join(scratch, `v${version}.db`)
      const old = new DatabaseSync(path)
      migrate(old, migrations.slice(0, version))
      old.exec(`ATTACH DATABASE '${join(scratch, 'current.db')}' AS current`)
      old.exec('INSERT INTO vault_meta SELECT * FROM current.vault_meta')
      old.exec('DETACH DATABASE current')
      old.close()

      expect(await restoreBackup(upload(readFileSync(path))), `version ${version}`).toEqual({ ok: true })
      expect(getDb().get('PRAGMA user_version')).toEqual({ user_version: migrations.length })
      expect(await unlockVault({ passphrase: PASSPHRASE })).not.toBeNull()

      lockVault()
      deleteDatabaseFiles()
    }
  })

  it('restores a backup of version 1 and of version 2 that holds a profile and a request, and migrates it with every value intact', async () => {
    // A vault as the app makes it today: the persona's whole profile and a request recorded as sent.
    await createVault(PASSPHRASE, FAST)
    const profile = await createProfile({ seal, open: openSealed }, FULL_PROFILE)
    const handle = forProfile({ seal, open: openSealed }, profile.id)
    listBrokers()
    const prepared = await prepareRequest(handle, {
      brokerSlug: 'equifax-marketing-au',
      kind: 'stop_marketing',
      channel: 'email',
      identifierIds: (await listProfileDetails(handle, profile.id)).addresses.map((address) => address.id),
      today: '2026-11-01',
    })
    if (!prepared.ok) throw new Error(prepared.reason)
    const sent = await markSent(handle, prepared.id, { sentDate: '2026-11-01' }, { today: '2026-11-01', serverToday: '2026-11-01' })
    expect(sent).toEqual({ ok: true })
    const before = {
      details: await listProfileDetails(handle, profile.id),
      request: await getRequest(handle, prepared.id),
      events: await listRequestEvents(handle, prepared.id),
    }
    expect(before.request?.letter.body).toContain('12 Banksia Street')
    const chunks: Uint8Array[] = []
    for await (const chunk of streamChunks(openBackup().stream)) chunks.push(chunk)
    writeFileSync(join(scratch, 'current.db'), Buffer.concat(chunks))
    lockVault()
    deleteDatabaseFiles()

    const TABLES = ['vault_meta', 'profiles', 'identifiers', 'brokers', 'requests', 'request_events', 'settings']
    for (let version = 1; version < migrations.length; version += 1) {
      // The same rows in a file as that version of the app wrote it: only the columns it had.
      const path = join(scratch, `full-v${version}.db`)
      const old = new DatabaseSync(path)
      migrate(old, migrations.slice(0, version))
      old.exec(`ATTACH DATABASE '${join(scratch, 'current.db')}' AS current`)
      for (const table of TABLES) {
        const columns = (old.prepare(`PRAGMA main.table_info(${table})`).all() as { name: string }[]).map((column) => column.name)
        old.exec(`INSERT INTO main.${table} (${columns.join(', ')}) SELECT ${columns.join(', ')} FROM current.${table}`)
      }
      old.exec('DETACH DATABASE current')
      const had = {
        version: old.prepare('PRAGMA user_version').get()?.user_version,
        identifierColumns: (old.prepare('PRAGMA table_info(identifiers)').all() as { name: string }[]).map((c) => c.name),
        requestColumns: (old.prepare('PRAGMA table_info(requests)').all() as { name: string }[]).map((c) => c.name),
      }
      old.close()
      expect(had.version, `version ${version}`).toBe(version)
      expect(had.requestColumns).not.toContain('complaint_sent_at')
      if (version === 1) expect(had.identifierColumns).not.toContain('position')

      expect(await restoreBackup(upload(readFileSync(path))), `version ${version}`).toEqual({ ok: true })
      expect(getDb().get('PRAGMA user_version')).toEqual({ user_version: migrations.length })
      expect(getDb().get('PRAGMA integrity_check')).toEqual({ integrity_check: 'ok' })

      // It opens with the passphrase it was made under, and everything in it reads back.
      expect(await unlockVault({ passphrase: PASSPHRASE })).not.toBeNull()
      const restored = await getFirstProfile(handle)
      expect(restored, `version ${version}`).toMatchObject({
        id: profile.id,
        firstName: PERSONA.firstName,
        lastName: PERSONA.lastName,
        jurisdiction: 'AU-QLD',
      })
      const details = await listProfileDetails(handle, profile.id)
      // By ID: the first version kept no order among a person's details, so
      // a file of that version has none to bring along.
      const values = (list: { id: string; value: string }[]) =>
        list.map(({ id, value }) => ({ id, value })).sort((a, b) => a.id.localeCompare(b.id))
      for (const group of ['formerNames', 'addresses', 'phones', 'emails'] as const) {
        expect(values(details[group]), `version ${version} ${group}`).toEqual(values(before.details[group]))
      }
      expect(details.emails.find((email) => email.isContactMailbox)?.value).toBe('zeb.quartermaine@example.test')

      const request = await getRequest(handle, prepared.id)
      expect(request, `version ${version}`).toMatchObject({
        status: 'sent',
        sentAt: '2026-11-01',
        dueAt: '2026-12-01',
        refToken: before.request?.refToken,
        // The columns this version did not have are there now, and empty.
        complaintSentAt: null,
        complaintDueAt: null,
      })
      expect(request?.letter).toEqual(before.request?.letter)
      expect((await listRequestEvents(handle, prepared.id)).map((event) => [event.type, event.occurredAt])).toEqual(
        before.events.map((event) => [event.type, event.occurredAt])
      )
      expect(listRequestSummaries(handle)).toHaveLength(1)

      lockVault()
      deleteDatabaseFiles()
    }
  })

  it('replaces a database file that holds no vault, and a journal left beside it', async () => {
    const made = await backupOfAVault()
    // Opened, so the file and the schema exist, but nobody set up a vault.
    getDb()
    writeFileSync(`${getDbPath()}-journal`, 'left over')
    expect(vaultExists()).toBe(false)

    expect(await restoreBackup(upload(made.backup))).toEqual({ ok: true })
    expect(readdirSync(dir)).toEqual(['remove-me.db'])
    expect(await unlockVault({ passphrase: PASSPHRASE })).not.toBeNull()
  })

  it('takes a file of exactly the largest size allowed as far as the checks', async () => {
    // Not a database, but not refused for its size either.
    const result = await restoreBackup(upload(new Uint8Array(RESTORE_MAX_BYTES), 1024 * 1024))
    expect(result).toEqual({ ok: false, reason: 'not_sqlite' })
    nothingWritten()
  })
})

describe('restoreBackup: never over an existing vault', () => {
  it('refuses while a vault exists and leaves it exactly as it was', async () => {
    const made = await backupOfAVault()
    await createVault('another passphrase entirely', FAST)
    lockVault()
    closeDb()
    const before = readFileSync(getDbPath())

    expect(await restoreBackup(upload(made.backup))).toEqual({ ok: false, reason: 'vault_exists' })

    closeDb()
    expect(readFileSync(getDbPath()).equals(before)).toBe(true)
    expect(readdirSync(dir)).toEqual(['remove-me.db'])
    expect(await unlockVault({ passphrase: 'another passphrase entirely' })).not.toBeNull()
  })

  it('does not read the upload at all when a vault exists', async () => {
    await createVault(PASSPHRASE, FAST)
    let pieces = 0
    async function* counted(): AsyncGenerator<Uint8Array> {
      for (;;) {
        pieces += 1
        yield new Uint8Array(1024)
      }
    }
    expect(await restoreBackup(counted())).toEqual({ ok: false, reason: 'vault_exists' })
    expect(pieces).toBe(0)
  })

  it('checks again at the last moment: a vault set up while the upload was read wins', async () => {
    const made = await backupOfAVault()
    async function* slow(): AsyncGenerator<Uint8Array> {
      const half = Math.floor(made.backup.byteLength / 2)
      yield made.backup.subarray(0, half)
      // Someone finishes setup in another tab while the file is still arriving.
      await createVault('another passphrase entirely', FAST)
      lockVault()
      yield made.backup.subarray(half)
    }

    expect(await restoreBackup(slow())).toEqual({ ok: false, reason: 'vault_exists' })

    expect(readdirSync(dir)).toEqual(['remove-me.db'])
    expect(await unlockVault({ passphrase: PASSPHRASE })).toBeNull()
    expect(await unlockVault({ passphrase: 'another passphrase entirely' })).not.toBeNull()
  })

  it('leaves alone a database file it cannot read', async () => {
    const made = await backupOfAVault()
    writeFileSync(getDbPath(), 'this was a vault once, and is damaged')

    expect(await restoreBackup(upload(made.backup))).toEqual({ ok: false, reason: 'vault_exists' })
    expect(readFileSync(getDbPath(), 'utf8')).toBe('this was a vault once, and is damaged')
  })
})

describe('restoreBackup: files that are refused, with nothing written', () => {
  it('refuses an empty upload', async () => {
    expect(await restoreBackup(upload(new Uint8Array(0)))).toEqual({ ok: false, reason: 'empty' })
    nothingWritten()
  })

  it('refuses a text file', async () => {
    const text = Buffer.from('Zebediah Quartermaine\nThis is not a database.\n'.repeat(50), 'utf8')
    expect(await restoreBackup(upload(text))).toEqual({ ok: false, reason: 'not_sqlite' })
    nothingWritten()
  })

  it('refuses a file that only starts like a database', async () => {
    const fake = Buffer.concat([Buffer.from('SQLite format 3\u0000', 'latin1'), Buffer.alloc(4096, 7)])
    const result = await restoreBackup(upload(fake))
    expect(result.ok).toBe(false)
    nothingWritten()
  })

  it('refuses a SQLite file that is not a vault', async () => {
    const path = join(scratch, 'other.db')
    const other = new DatabaseSync(path)
    other.exec("CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT); INSERT INTO notes (body) VALUES ('hello')")
    other.close()

    expect(await restoreBackup(upload(readFileSync(path)))).toEqual({ ok: false, reason: 'not_a_vault' })
    nothingWritten()
  })

  it('refuses a database with the right version number and the wrong tables', async () => {
    const path = join(scratch, 'pretend.db')
    const other = new DatabaseSync(path)
    other.exec(`CREATE TABLE vault_meta (id INTEGER PRIMARY KEY); PRAGMA user_version = ${migrations.length}`)
    other.close()

    expect(await restoreBackup(upload(readFileSync(path)))).toEqual({ ok: false, reason: 'not_a_vault' })
    nothingWritten()
  })

  it('refuses a database with the schema of a vault and no vault in it', async () => {
    const path = join(scratch, 'empty-vault.db')
    const empty = new DatabaseSync(path)
    migrate(empty)
    empty.close()

    expect(await restoreBackup(upload(readFileSync(path)))).toEqual({ ok: false, reason: 'not_a_vault' })
    nothingWritten()
  })

  it('refuses a backup made by a newer version of the app', async () => {
    const made = await backupOfAVault()
    const newer = editable(made.backup, (db) => db.exec(`PRAGMA user_version = ${migrations.length + 1}`))

    expect(await restoreBackup(upload(newer))).toEqual({ ok: false, reason: 'newer_version' })
    nothingWritten()
  })

  it('refuses a vault that carries anything this app did not put there: a trigger, a view, a table, an index', async () => {
    const made = await backupOfAVault()
    const additions = [
      "CREATE TRIGGER planted AFTER INSERT ON settings BEGIN UPDATE vault_meta SET kdf = 'none'; END",
      'CREATE VIEW planted AS SELECT * FROM vault_meta',
      'CREATE TABLE planted (id INTEGER PRIMARY KEY)',
      'CREATE INDEX planted ON settings (updated_at)',
      'DROP TRIGGER request_events_append_only',
      'ALTER TABLE settings ADD COLUMN planted TEXT',
    ]
    for (const sql of additions) {
      const changed = editable(made.backup, (db) => db.exec(sql))
      expect(await restoreBackup(upload(changed)), sql).toEqual({ ok: false, reason: 'not_a_vault' })
      nothingWritten()
    }
  })

  it('refuses a vault whose key record is not one this app can use', async () => {
    const made = await backupOfAVault()
    const changes = [
      "UPDATE vault_meta SET kdf = 'none'",
      `UPDATE vault_meta SET kdf_params = '{"N":2,"r":8,"p":1}'`,
      `UPDATE vault_meta SET kdf_params = '{"N":1073741824,"r":8,"p":1}'`,
      "UPDATE vault_meta SET kdf_params = 'not json'",
      "UPDATE vault_meta SET wrapped_dek = 'not json'",
      "UPDATE vault_meta SET recovery_wrapped_dek = '{}'",
      "UPDATE vault_meta SET salt = ''",
      'UPDATE vault_meta SET key_version = 0',
      'DELETE FROM vault_meta',
    ]
    for (const sql of changes) {
      const changed = editable(made.backup, (db) => db.exec(sql))
      expect(await restoreBackup(upload(changed)), sql).toEqual({ ok: false, reason: 'not_a_vault' })
      nothingWritten()
    }
  })

  it('refuses a key record that asks for more work to unlock than this build’s own key settings', async () => {
    const made = await backupOfAVault()
    const withParams = (params: object) =>
      editable(made.backup, (db) =>
        db.prepare('UPDATE vault_meta SET kdf_params = ?').run(JSON.stringify({ ...params, normalisation: 'NFKC' }))
      )
    // This build's own settings, as a vault made by it records them.
    expect(DEFAULT_SCRYPT_PARAMS).toEqual({ N: 2 ** 17, r: 8, p: 1 })

    // Each inside the bounds any vault file is held to, and each above this build's own cost:
    // more memory (a higher N or r), or more passes (a higher p).
    for (const higher of [
      { N: 2 ** 18, r: 8, p: 1 },
      { N: 2 ** 20, r: 16, p: 4 },
      { N: 2 ** 17, r: 16, p: 1 },
      { N: 2 ** 17, r: 8, p: 2 },
      { N: 2 ** 16, r: 16, p: 2 },
    ]) {
      expect(await restoreBackup(upload(withParams(higher))), JSON.stringify(higher)).toEqual({
        ok: false,
        reason: 'too_costly',
      })
      nothingWritten()
    }

    // This build's own cost, or less, is restored as before (the file then opens with whatever
    // the backup was made under; these settings are only how much work an unlock may take).
    for (const allowed of [DEFAULT_SCRYPT_PARAMS, { N: 2 ** 16, r: 16, p: 1 }, { N: 2 ** 14, r: 8, p: 1 }]) {
      expect(await restoreBackup(upload(withParams(allowed))), JSON.stringify(allowed)).toEqual({ ok: true })
      closeDb()
      deleteDatabaseFiles()
    }
  })

  it('refuses a database in write-ahead-log mode, which this app never writes', async () => {
    const made = await backupOfAVault()
    const wal = editable(made.backup, (db) => db.exec('PRAGMA journal_mode = WAL'))
    expect(wal[18]).toBe(2)

    expect(await restoreBackup(upload(wal))).toEqual({ ok: false, reason: 'not_a_vault' })
    nothingWritten()
  })

  it('refuses a backup that is cut short or damaged', async () => {
    const made = await backupOfAVault()

    const cut = made.backup.subarray(0, made.backup.byteLength - 4096)
    expect((await restoreBackup(upload(cut))).ok).toBe(false)
    nothingWritten()

    const damaged = Buffer.from(made.backup)
    // Past the first page (the header and the schema), into the tables.
    damaged.fill(0xff, 4096 * 2, 4096 * 2 + 2048)
    expect((await restoreBackup(upload(damaged))).ok).toBe(false)
    nothingWritten()
  })

  it('refuses a backup that lost any of its end, down to one byte, and one that lost a whole page', async () => {
    const made = await backupOfAVault()
    // The sealed row is in the file, so a cut can take part of it.
    expect(made.backup.byteLength % 4096).toBe(0)

    for (const lost of [1, 512, 2048, 4095, 4096]) {
      const cut = made.backup.subarray(0, made.backup.byteLength - lost)
      expect(await restoreBackup(upload(cut)), `${lost} bytes lost`).toEqual({ ok: false, reason: 'wrong_size' })
      nothingWritten()
    }
  })

  it('refuses a backup with anything after the database: one byte, or a whole page', async () => {
    const made = await backupOfAVault()

    for (const extra of [1, 4096]) {
      const padded = Buffer.concat([made.backup, Buffer.alloc(extra, 0x5a)])
      expect(await restoreBackup(upload(padded)), `${extra} bytes added`).toEqual({ ok: false, reason: 'wrong_size' })
      nothingWritten()
    }
  })

  it('says a header that gives no usable size is not a backup of this app, not that part of it is missing', async () => {
    const made = await backupOfAVault()

    // No page count (as a file last written by a very old SQLite has it).
    const uncounted = Buffer.from(made.backup)
    uncounted.writeUInt32BE(0, 28)
    expect(await restoreBackup(upload(uncounted))).toEqual({ ok: false, reason: 'not_a_vault' })
    nothingWritten()

    // A page count the header itself says is out of date.
    const outOfDate = Buffer.from(made.backup)
    outOfDate.writeUInt32BE(outOfDate.readUInt32BE(92) + 1, 92)
    expect(await restoreBackup(upload(outOfDate))).toEqual({ ok: false, reason: 'not_a_vault' })
    nothingWritten()
  })

  it('refuses a page size that is no page size, even when the count makes the sizes agree', async () => {
    const made = await backupOfAVault()
    // Each file below is cut to a length chosen here, so the case does not
    // depend on how long a backup happens to be: page size times page count
    // is exactly the length of the file, and only the page size is wrong.
    const cases: [pageSize: number, pages: number][] = [
      [1000, 24], // not a power of two
      [3000, 8], // not a power of two
      [256, 96], // a power of two, under the smallest SQLite uses
      [0, 24], // none at all
    ]
    for (const [pageSize, pages] of cases) {
      const length = pageSize === 0 ? 24_000 : pageSize * pages
      expect(made.backup.byteLength).toBeGreaterThan(length)
      const odd = Buffer.from(made.backup.subarray(0, length))
      odd.writeUInt16BE(pageSize, 16)
      odd.writeUInt32BE(pages, 28)
      expect(await restoreBackup(upload(odd)), `page size ${pageSize}`).toEqual({ ok: false, reason: 'not_a_vault' })
      nothingWritten()
    }

    // The same cut with a page size SQLite does use, and a count that agrees, gets as far as being opened.
    const plausible = Buffer.from(made.backup.subarray(0, 512 * 48))
    plausible.writeUInt16BE(512, 16)
    plausible.writeUInt32BE(48, 28)
    const result = await restoreBackup(upload(plausible))
    expect(result.ok).toBe(false)
    expect(result).not.toEqual({ ok: false, reason: 'wrong_size' })
    nothingWritten()
  })

  it('refuses a file of the right size that does not pass the integrity check', async () => {
    const made = await backupOfAVault()
    writeFileSync(join(scratch, 'whole.db'), made.backup)
    const whole = new DatabaseSync(join(scratch, 'whole.db'), { readOnly: true })
    const root = Number(whole.prepare("SELECT rootpage FROM sqlite_schema WHERE name = 'settings'").get()?.rootpage)
    whole.close()
    expect(root).toBeGreaterThan(1)

    // The table's first page says it holds far more rows than fit on a page.
    const damaged = Buffer.from(made.backup)
    damaged.writeUInt16BE(0xffff, (root - 1) * 4096 + 3)
    expect(damaged.byteLength).toBe(made.backup.byteLength)

    expect(await restoreBackup(upload(damaged))).toEqual({ ok: false, reason: 'damaged' })
    nothingWritten()
  })

  it('refuses a file over the size limit, and stops reading as soon as it is over', async () => {
    const megabyte = new Uint8Array(1024 * 1024)
    const limit = RESTORE_MAX_BYTES / megabyte.byteLength
    let pieces = 0
    async function* endless(): AsyncGenerator<Uint8Array> {
      for (;;) {
        pieces += 1
        yield megabyte
      }
    }

    expect(RESTORE_MAX_BYTES).toBe(50 * 1024 * 1024)
    expect(await restoreBackup(endless())).toEqual({ ok: false, reason: 'too_large' })
    expect(pieces).toBe(limit + 1)
    nothingWritten()
  })

  it('removes its working file when the upload breaks off', async () => {
    const made = await backupOfAVault()
    async function* broken(): AsyncGenerator<Uint8Array> {
      yield made.backup.subarray(0, 1000)
      throw new Error('connection lost')
    }
    await expect(restoreBackup(broken())).rejects.toThrow('connection lost')
    nothingWritten()
  })

  it('keeps its working file private while it checks it', async () => {
    const made = await backupOfAVault()
    const seen: number[] = []
    async function* watched(): AsyncGenerator<Uint8Array> {
      yield made.backup.subarray(0, 1000)
      for (const name of readdirSync(dir)) {
        expect(name).toMatch(/^\.restore-[0-9a-f-]{36}\.tmp$/)
        seen.push(statSync(join(dir, name)).mode & 0o777)
      }
      yield made.backup.subarray(1000)
    }
    await restoreBackup(watched())
    expect(seen).toEqual([0o600])
  })

})
