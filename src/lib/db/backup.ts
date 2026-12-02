/**
 * A consistent copy of the database file, for "Download backup".
 *
 * `VACUUM INTO` writes a complete, compacted copy as of one moment, even
 * while the app keeps using the database. The copy is as private as the
 * original: everything personal in it is still sealed, and it opens with
 * the passphrase or recovery key the vault has at that moment.
 *
 * The copy is written to a working file in the data directory, opened, and
 * its name removed at once. From then on it exists only for as long as this
 * process holds it open: when the download ends, is dropped, or the server
 * dies, the operating system frees it. It is handed over in small pieces,
 * so the whole file is never in memory.
 */
import 'server-only'
import { closeSync, fstatSync, openSync, readSync, rmSync, unlinkSync } from 'node:fs'
import { dbFileExists, getDb } from './index'
import { sweepTempFiles, tempPath } from './temp-files'

/** The size of the pieces a backup is read and sent in. */
export const BACKUP_CHUNK_BYTES = 64 * 1024

export interface BackupCopy {
  /** The length of the copy in bytes. */
  size: number
  /** The copy, once. Reading it to its end, or cancelling it, releases the file. */
  stream: ReadableStream<Uint8Array>
}

/**
 * Makes a backup copy and opens it for reading.
 *
 * @param onWorkingFile for tests: called with the working file's path while it still has one
 * @throws when there is no database yet (it is not created for this)
 */
export function openBackup(onWorkingFile?: (path: string) => void): BackupCopy {
  if (!dbFileExists()) throw new Error('There is no database to back up')
  sweepTempFiles()

  const path = tempPath('backup')
  let fd: number
  try {
    // Created empty and private first: SQLite would create it with the
    // default mode. `VACUUM INTO` accepts a file that exists and is empty.
    closeSync(openSync(path, 'wx', 0o600))
    getDb().run('VACUUM INTO ?', path)
    onWorkingFile?.(path)
    fd = openSync(path, 'r')
  } catch (error) {
    rmSync(path, { force: true })
    throw error
  }

  // Where a file in use cannot lose its name (Windows), it goes when the
  // copy is released, and `sweepTempFiles` clears what a killed process left.
  let named = true
  try {
    unlinkSync(path)
    named = false
  } catch {}

  let released = false
  const release = () => {
    if (released) return
    released = true
    try {
      closeSync(fd)
    } catch {}
    if (named) rmSync(path, { force: true })
  }

  let size: number
  try {
    size = fstatSync(fd).size
  } catch (error) {
    release()
    throw error
  }

  let position = 0
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      try {
        const chunk = new Uint8Array(BACKUP_CHUNK_BYTES)
        const read = readSync(fd, chunk, 0, chunk.byteLength, position)
        if (read === 0) {
          release()
          controller.close()
          return
        }
        position += read
        controller.enqueue(read === chunk.byteLength ? chunk : chunk.subarray(0, read))
      } catch (error) {
        release()
        controller.error(error)
      }
    },
    cancel() {
      release()
    },
  })

  return { size, stream }
}
