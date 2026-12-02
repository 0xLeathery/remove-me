import { RESTORE_MAX_BYTES, restoreBackup, streamChunks, type RestoreProblem } from '@/lib/db/restore'
import { forbidden, guardRequest, newSecurityHeaders } from '@/lib/security/guard'
import { RESTORE_TOO_LARGE } from '@/lib/security/limits'
import { lockVault } from '@/lib/vault'
import { DEFAULT_SCRYPT_PARAMS } from '@/lib/vault/kdf'

/**
 * "Restore from a backup file": takes the bytes of a backup and, when there
 * is no vault, makes them the vault. See `src/lib/db/restore.ts` for what
 * is checked, and how.
 *
 *   200 { ok: true }                  restored; the vault is locked
 *   4xx { ok: false, error: "..." }   why not; nothing was written
 *   403 Forbidden                     not from this app's own page; nothing was read
 *
 * - **This route is outside the proxy** (`config.matcher` in `src/proxy.ts`),
 *   so that Next.js does not copy the upload into memory. Nothing stands in
 *   front of it. It does itself, first and with the proxy's own functions,
 *   everything the proxy does for every other route: the Host allow-list,
 *   the Origin and `Sec-Fetch-Site` checks (`guardRequest`), and the
 *   security headers on every answer (`newSecurityHeaders`). A request that
 *   fails the guard is answered before one byte of its body is read.
 * - There is no session to check: with no vault there is nobody to be. Two
 *   more checks of its own: the browser's `Sec-Fetch-Site` mark, when
 *   present, must say `same-origin`; and the body must be sent as
 *   `application/octet-stream`, which no plain HTML form can do and which a
 *   page on another origin could only send after a permission request this
 *   app never grants.
 * - The body is read as a stream, written to a working file as it arrives
 *   and counted: the first byte over 50 MB ends the reading. It is the
 *   file's bytes and nothing else. No file name is sent, and none is used.
 * - An upload that breaks off part-way is an ordinary outcome: the working
 *   file is removed, one line says so in the log, and nothing is thrown.
 * - It never restores over an existing vault.
 * - Nothing from the file is repeated in an answer or written to the log.
 */
export const dynamic = 'force-dynamic'

const NOTHING = 'Nothing was restored.'
/** The memory this build's own key settings take for one try of a passphrase (128 × N × r bytes). */
const OWN_KDF_MB = (128 * DEFAULT_SCRYPT_PARAMS.N * DEFAULT_SCRYPT_PARAMS.r) / 2 ** 20

const PROBLEMS: Record<RestoreProblem, { status: number; error: string }> = {
  vault_exists: {
    status: 409,
    error: `This install already has a vault, and a backup is never restored over one. To replace it, unlock it and use “Delete everything” in Settings first. ${NOTHING}`,
  },
  empty: { status: 400, error: `That file is empty. ${NOTHING}` },
  // The guard in front of the framework gives the same answer first, for an
  // upload whose declared or counted size is over the cap (`src/lib/security/front.ts`).
  too_large: { status: 413, error: RESTORE_TOO_LARGE },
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
  too_costly: {
    status: 400,
    error: `That backup asks for more work to unlock than this version of remove-me allows: its key settings would make every try of the passphrase take more memory or more time than this version’s own (about ${OWN_KDF_MB} MB). This version never writes settings like those, so the file was changed, or made by another version of the app. ${NOTHING}`,
  },
  damaged: {
    status: 400,
    error: `That file is damaged: it does not pass the database’s own check. ${NOTHING}`,
  },
}

type Answer = (status: number, body: { ok: true } | { ok: false; error: string }) => Response

/**
 * The guard and the headers the proxy would have applied. `refusal` is the
 * answer to give at once, before anything else is looked at.
 */
function enter(request: Request): { refusal: Response | null; security: Record<string, string>; answer: Answer } {
  const { headers: security } = newSecurityHeaders()
  const answer: Answer = (status, body) =>
    Response.json(body, { status, headers: { ...security, 'cache-control': 'no-store' } })

  const guard = guardRequest(request, new URL(request.url).protocol)
  if (guard.allowed) return { refusal: null, security, answer }
  const refusal = forbidden(security)
  return { refusal: new Response(refusal.body, refusal.init), security, answer }
}

export async function POST(request: Request): Promise<Response> {
  // Before anything else, and before the body is touched.
  const { refusal, answer } = enter(request)
  if (refusal) return refusal
  const refuse = (problem: RestoreProblem) => answer(PROBLEMS[problem].status, { ok: false, error: PROBLEMS[problem].error })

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
    // The working file is already gone (`restoreBackup` removes it on every path).
    if (request.signal.aborted) {
      // The browser went away part-way. Nobody is left to answer; the
      // answer below is for the record of the request only.
      console.warn('remove-me: a restore upload broke off before the whole file had arrived. Nothing was restored.')
      return answer(400, { ok: false, error: `The upload broke off before the whole file had arrived. ${NOTHING}` })
    }
    console.error('remove-me: a restore could not be completed (the file could not be received or saved)')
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

/**
 * Every other method. Next.js would answer these itself, with no guard and
 * none of the security headers, because the proxy is not in front of this
 * route: so the route answers them.
 */
function notAllowed(request: Request): Response {
  const { refusal, security } = enter(request)
  if (refusal) return refusal
  return new Response(null, { status: 405, headers: { ...security, allow: 'POST', 'cache-control': 'no-store' } })
}

export async function GET(request: Request): Promise<Response> {
  return notAllowed(request)
}

export async function HEAD(request: Request): Promise<Response> {
  return notAllowed(request)
}

export async function PUT(request: Request): Promise<Response> {
  return notAllowed(request)
}

export async function PATCH(request: Request): Promise<Response> {
  return notAllowed(request)
}

export async function DELETE(request: Request): Promise<Response> {
  return notAllowed(request)
}

export async function OPTIONS(request: Request): Promise<Response> {
  return notAllowed(request)
}
