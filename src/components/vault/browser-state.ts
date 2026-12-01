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
