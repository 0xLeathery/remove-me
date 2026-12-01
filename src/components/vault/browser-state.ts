/**
 * What this browser tab knows about the vault, for the two components that
 * keep vault data off the screen once the vault has locked:
 * `VaultWatch` (on every screen behind the vault) and `FreshDocument` (on
 * the setup and unlock screens).
 *
 * Kept in memory only. Nothing here goes into storage, and the channel
 * between tabs carries one fixed word, never data.
 */

let vaultContentShown = false

/** Records that this document has rendered a screen from behind the vault. */
export function noteVaultContentShown(): void {
  vaultContentShown = true
}

/** Whether this document has ever rendered a screen from behind the vault. */
export function vaultContentWasShown(): boolean {
  return vaultContentShown
}

let leaving = false

/**
 * Records that the app itself is about to replace this document with a
 * full page load: the vault has closed (nothing typed can be saved any
 * more), or what was typed has just been saved. The "you have unsaved
 * entries" prompt must not hold the page open then.
 */
export function noteDocumentLeaving(): void {
  leaving = true
}

/** Whether the app is replacing this document (see `noteDocumentLeaving`). */
export function isDocumentLeaving(): boolean {
  return leaving
}

const unsavedSources = new Set<symbol>()

/**
 * Registers something on the page that holds entries which are not saved
 * (see `useUnsavedWarning`).
 *
 * @returns a function to call once they are saved or discarded
 */
export function noteUnsavedWork(): () => void {
  const source = Symbol('unsaved')
  unsavedSources.add(source)
  return () => {
    unsavedSources.delete(source)
  }
}

/** Whether anything on the page holds entries that are not saved. */
export function hasUnsavedWork(): boolean {
  return unsavedSources.size > 0
}

const checkListeners = new Set<() => void>()

/**
 * Asks this tab's `VaultWatch` to check with the server now. Used when
 * something in the page has reason to think the vault has closed.
 */
export function requestVaultCheck(): void {
  for (const listener of checkListeners) listener()
}

/**
 * Calls `listener` when a check is asked for with `requestVaultCheck`.
 *
 * @returns a function that stops listening
 */
export function onVaultCheckRequested(listener: () => void): () => void {
  checkListeners.add(listener)
  return () => {
    checkListeners.delete(listener)
  }
}

const CHANNEL = 'remove-me.vault'
const CLOSED = 'closed'

/**
 * Tells this browser's other tabs that the vault may have closed. They ask
 * the server again; the message itself is not trusted to mean anything.
 */
export function announceVaultClosed(): void {
  if (typeof BroadcastChannel === 'undefined') return
  const channel = new BroadcastChannel(CHANNEL)
  channel.postMessage(CLOSED)
  channel.close()
}

/**
 * Calls `listener` when another tab announces that the vault may have closed.
 *
 * @returns a function that stops listening
 */
export function onVaultClosedElsewhere(listener: () => void): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {}
  const channel = new BroadcastChannel(CHANNEL)
  channel.onmessage = (event) => {
    if (event.data === CLOSED) listener()
  }
  return () => channel.close()
}
