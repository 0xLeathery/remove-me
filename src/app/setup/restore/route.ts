import { RESTORE_MAX_BYTES, restoreBackup, streamChunks, type RestoreProblem } from '@/lib/db/restore'
import { lockVault } from '@/lib/vault'

/**
 * "Restore from a backup file": takes the bytes of a backup and, when there
 * is no vault, makes them the vault. See `src/lib/db/restore.ts` for what
 * is checked, and how.
 *
 *   200 { ok: true }                  restored; the vault is locked
 *   4xx { ok: false, error: "..." }   why not; nothing was written
 *
 * - There is no session to check: with no vault there is nobody to be. What
 *   stands in front of this route is the Host and Origin guard in
 *   `src/proxy.ts`, which refuses a POST from any other site or port. This
 *   handler adds two checks of its own: the browser's own `Sec-Fetch-Site`
 *   mark, when present, must say `same-origin`; and the body must be sent
 *   as `application/octet-stream`, which no plain HTML form can do and
 *   which a page on another origin could only send after a permission
 *   request this app never grants.
 * - The body is the file's bytes and nothing else. No file name is sent,
 *   and none is used.
 * - It never restores over an existing vault.
 * - Nothing from the file is repeated in an answer or written to the log.
 */
export const dynamic = 'force-dynamic'

const NOTHING = 'Nothing was restored.'

const PROBLEMS: Record<RestoreProblem, { status: number; error: string }> = {
  vault_exists: {
    status: 409,
    error: `This install already has a vault, and a backup is never restored over one. To replace it, unlock it and use “Delete everything” in Settings first. ${NOTHING}`,
  },
  empty: { status: 400, error: `That file is empty. ${NOTHING}` },
  too_large: {
    status: 413,
    error: `That file is larger than 50 MB, which no backup of this app is. ${NOTHING}`,
  },
  not_sqlite: {
    status: 400,
    error: `That file is not a backup of this app: it is not a database file. ${NOTHING}`,
  },
  wrong_size: {
    status: 400,
    error: `That file is not a whole backup: it is not the size its own header gives, so part of it is missing or something was added to it. ${NOTHING}`,
  },
  not_a_vault: {
    status: 400,
    error: `That file is a database, but not a vault made by this app. ${NOTHING}`,
  },
  newer_version: {
    status: 400,
    error: `That backup was made by a newer version of remove-me than this one. Update the app, then restore it. ${NOTHING}`,
  },
  damaged: {
    status: 400,
    error: `That file is damaged: it does not pass the database’s own check. ${NOTHING}`,
  },
}

function answer(status: number, body: { ok: true } | { ok: false; error: string }): Response {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } })
}

function refuse(problem: RestoreProblem): Response {
  return answer(PROBLEMS[problem].status, { ok: false, error: PROBLEMS[problem].error })
}

export async function POST(request: Request): Promise<Response> {
  const fetchSite = request.headers.get('sec-fetch-site')
  if (fetchSite !== null && fetchSite.trim().toLowerCase() !== 'same-origin') {
    return answer(403, { ok: false, error: `This request did not come from this app’s own page. ${NOTHING}` })
  }

  const type = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  if (type !== 'application/octet-stream') {
    return answer(415, { ok: false, error: `Send the backup file itself, from the first screen of this app. ${NOTHING}` })
  }

  // What the browser says first; the bytes are counted as they arrive too.
  const declared = Number(request.headers.get('content-length') ?? Number.NaN)
  if (Number.isFinite(declared) && declared > RESTORE_MAX_BYTES) return refuse('too_large')
  if (!request.body) return refuse('empty')

  let result
  try {
    result = await restoreBackup(streamChunks(request.body))
  } catch {
    // The upload broke off, or the data directory could not be written.
    console.error('remove-me: a restore could not be completed (the upload broke off or could not be saved)')
    return answer(500, {
      ok: false,
      error: `The file could not be received or saved in the data directory. ${NOTHING}`,
    })
  }
  if (!result.ok) return refuse(result.reason)

  // No key is in memory for a vault that did not exist a moment ago; this
  // makes it certain. The person unlocks with the backup's own passphrase.
  lockVault()
  return answer(200, { ok: true })
}
