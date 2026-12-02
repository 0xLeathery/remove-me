/**
 * The vault's public API for pages and server actions.
 *
 * Typical use in a data page (server component):
 *
 *   const vault = await requireUnlocked()          // redirects if not unlocked
 *   const row = getDb().get<...>('SELECT id, sealed FROM profiles WHERE id = ?', id)
 *   const data = await vault.open<ProfileData>('profiles', row.id, row.sealed)
 *
 * and in a server action:
 *
 *   const guard = await requireUnlockedForAction()
 *   if (!guard.ok) return { error: guard.error }
 *   const sealed = await guard.vault.seal('profiles', id, data)
 *
 * Rules:
 * - Call one of the two guards in every data page and every server action.
 *   Layouts are not re-run on client-side navigation, so the layout's own
 *   check is not enough.
 * - Seal and open only through the handle a guard returns. The row ID must
 *   exist before sealing (use `crypto.randomUUID()`), because the sealed
 *   value is bound to `table:rowId:keyVersion`.
 * - Nothing here ever logs or returns a secret except `setUpVault` and
 *   `replaceRecoveryKey`, each of which returns a new recovery key exactly
 *   once.
 * - These guards are the gate. The browser adds a second layer on top (see
 *   `src/components/vault/vault-watch.tsx`): it moves a page that is no
 *   longer unlocked to the unlock screen, and drops what the tab remembers.
 */
import 'server-only'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import {
  chooseSessionPerson,
  createVault,
  lockVault,
  openSealed,
  seal,
  sessionPerson,
  sessionTimeLeftMs,
  sessionUnlockedWith,
  settleSessionPerson,
  unlockVault,
  vaultStatus,
  type SealedTable,
  type SessionPerson,
  type UnlockMethod,
  type VaultStatus,
} from './core'

export {
  PASSPHRASE_MAX_LENGTH,
  PASSPHRASE_MIN_LENGTH,
  SealedValueError,
  VaultExistsError,
  VaultLockedError,
  WeakPassphraseError,
  changePassphrase,
  changePassphraseWithRecoveryKey,
  confirmRecoveryKey,
  isSealedValueError,
  lockVault,
  passphraseProblem,
  recoveryKeyPending,
  replaceRecoveryKey,
  secretOpensVault,
  vaultExists,
} from './core'
export type { PassphraseProblem, RekeyFailure, SealedTable, SessionPerson, UnlockMethod, VaultStatus } from './core'

export const SESSION_COOKIE = 'rm_session'

/** Sealing access, handed out only to requests that passed a guard. */
export interface UnlockedVault {
  /** Seals a JSON value for the `sealed` column of row `rowId` in `table`. */
  seal(table: SealedTable, rowId: string, value: unknown): Promise<string>
  /** Opens a sealed value read from row `rowId` in `table`. Throws if it does not belong there. */
  open<T = unknown>(table: SealedTable, rowId: string, sealed: string): Promise<T>
}

export type ActionGuard =
  | { ok: true; vault: UnlockedVault }
  | { ok: false; reason: 'uninitialised' | 'locked'; error: string }

const handle: UnlockedVault = Object.freeze({
  seal,
  open: openSealed,
})

async function readSessionToken(): Promise<string | undefined> {
  return (await cookies()).get(SESSION_COOKIE)?.value
}

async function writeSessionCookie(token: string): Promise<void> {
  // A session cookie (no expiry): it goes when the browser closes. `secure`
  // is off because the app is served over plain http on localhost.
  ;(await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'strict',
    path: '/',
    secure: false,
  })
}

/**
 * The vault's state for the current request: `uninitialised` (no vault
 * yet), `locked` or `unlocked`. Applies the idle auto-lock, and counts as
 * activity when the request carries the session cookie.
 */
export async function getVaultStatus(): Promise<VaultStatus> {
  return vaultStatus(await readSessionToken())
}

/**
 * How long this browser's session has before the idle auto-lock, in
 * milliseconds, or `null` when the vault is not unlocked for this request.
 * Does not count as activity. Only `GET /vault/status` should need it.
 */
export async function getSessionTimeLeftMs(): Promise<number | null> {
  return sessionTimeLeftMs(await readSessionToken())
}

/**
 * How this browser's session was unlocked (`passphrase`, which includes
 * setting the vault up, or `recovery_key`), or `null` when the vault is
 * not unlocked for this request. The server remembers it in memory with
 * the key; it is in no cookie and no file. Does not count as activity:
 * call it after a guard.
 */
export async function getUnlockMethod(): Promise<UnlockMethod | null> {
  return sessionUnlockedWith(await readSessionToken())
}

/**
 * Whose profile this browser's session works on (a profile's ID, or `null`
 * for the first profile created) and the mark of that choice, or `null`
 * when the vault is not unlocked for this request. The server keeps it in
 * memory with the key; it is in no cookie, no URL and no file. Does not
 * count as activity: call it after a guard.
 *
 * Pages and actions do not call this: they ask `src/lib/profile/guard.ts`
 * for the active profile, which also checks that the profile exists.
 */
export async function getSessionPerson(): Promise<SessionPerson | null> {
  return sessionPerson(await readSessionToken())
}

/**
 * Chooses whose profile this browser's session works on from now. Call
 * from a server action only, after checking that the profile exists. A
 * change of person gives the choice a new mark; choosing the person the
 * session already works on changes nothing.
 *
 * @returns the mark of the choice as it now stands, or `null` when the
 *   vault is not unlocked for this request
 */
export async function chooseProfile(profileId: string | null): Promise<string | null> {
  const token = await readSessionToken()
  if (!chooseSessionPerson(token, profileId)) return null
  return sessionPerson(token)?.mark ?? null
}

/**
 * Records that the pages rendered under `mark` were rendered for
 * `profileId`, for a session that had chosen nobody (see
 * `settleSessionPerson`). Only `src/lib/profile/guard.ts` calls this.
 *
 * @returns whether the session is at `mark` and works on `profileId`
 */
export async function settleProfile(mark: string, profileId: string): Promise<boolean> {
  return settleSessionPerson(await readSessionToken(), mark, profileId)
}

/**
 * Guard for pages and layouts. Redirects to `/setup` when there is no vault
 * and to `/unlock` when it is locked for this request; otherwise returns the
 * sealing handle.
 */
export async function requireUnlocked(): Promise<UnlockedVault> {
  const status = await getVaultStatus()
  if (status === 'uninitialised') redirect('/setup')
  if (status === 'locked') redirect('/unlock')
  return handle
}

/**
 * Guard for server actions. Never redirects: returns `{ ok: false, error }`
 * for the action to pass back to its caller.
 */
export async function requireUnlockedForAction(): Promise<ActionGuard> {
  const status = await getVaultStatus()
  if (status === 'unlocked') return { ok: true, vault: handle }
  return {
    ok: false,
    reason: status,
    error:
      status === 'locked'
        ? 'The vault is locked. Unlock it and try again.'
        : 'The vault has not been set up yet.',
  }
}

/**
 * Creates the vault, unlocks it and sets the session cookie. Call from a
 * server action only (it writes a cookie).
 *
 * @returns the recovery key. This is the only time it is available.
 * @throws WeakPassphraseError, VaultExistsError
 */
export async function setUpVault(passphrase: string): Promise<{ recoveryKey: string }> {
  const { recoveryKey, sessionToken } = await createVault(passphrase)
  await writeSessionCookie(sessionToken)
  return { recoveryKey }
}

/**
 * Tries to unlock with the passphrase or the recovery key. On success sets
 * a new session cookie (ending any earlier session) and returns `true`.
 * Call from a server action only.
 */
export async function unlock(
  secret: { passphrase: string } | { recoveryKey: string }
): Promise<boolean> {
  const result = await unlockVault(secret)
  if (!result) return false
  await writeSessionCookie(result.sessionToken)
  return true
}

/**
 * Locks the vault for the current session: clears the key from memory and
 * removes the session cookie. A request that does not hold the session only
 * loses its own (stale) cookie; it cannot lock someone else's session.
 * Call from a server action only.
 *
 * To clear the key unconditionally (for example before deleting the data
 * directory), use `lockVault()`.
 */
export async function lock(): Promise<void> {
  if ((await getVaultStatus()) === 'unlocked') lockVault()
  ;(await cookies()).delete(SESSION_COOKIE)
}
