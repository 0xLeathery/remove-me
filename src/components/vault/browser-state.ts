/**
 * What this browser tab knows about the vault, for the two components that
 * keep vault data off the screen once the vault has locked:
 * `VaultWatch` (on every screen behind the vault) and `FreshDocument` (on
 * the setup and unlock screens).
 *
 * Kept in memory only. Nothing here goes into storage, and the channel
 * between tabs carries one of two fixed words, never data: not who the
 * session works on, and not the mark of that choice.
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

let switchingPerson = false

/**
 * Records that this tab has just asked the server to switch person (or
 * that the answer has arrived). While the answer is on its way the server
 * already works on the new person and this page still shows the old one:
 * `VaultWatch` must wait for the new page, not read the old one again.
 */
export function notePersonSwitching(switching: boolean): void {
  switchingPerson = switching
}

/** Whether this tab's own switch of person is still on its way (see `notePersonSwitching`). */
export function isPersonSwitching(): boolean {
  return switchingPerson
}

const CHANNEL = 'remove-me.vault'
const CLOSED = 'closed'
const PERSON = 'person'

function announce(word: string): void {
  if (typeof BroadcastChannel === 'undefined') return
  const channel = new BroadcastChannel(CHANNEL)
  channel.postMessage(word)
  channel.close()
}

/**
 * Tells this browser's other tabs that the vault may have closed. They ask
 * the server again; the message itself is not trusted to mean anything.
 */
export function announceVaultClosed(): void {
  announce(CLOSED)
}

/**
 * Tells this browser's other tabs that the session may now work on another
 * person of the household. They ask the server again, and a tab that shows
 * someone else reads itself afresh. The message says only that: who it is
 * now is never sent between tabs.
 */
export function announcePersonChanged(): void {
  announce(PERSON)
}

/**
 * Calls `listener` when another tab announces that the vault may have
 * closed, or that the session may work on another person now.
 *
 * @returns a function that stops listening
 */
export function onVaultClosedElsewhere(listener: () => void): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {}
  const channel = new BroadcastChannel(CHANNEL)
  channel.onmessage = (event) => {
    if (event.data === CLOSED || event.data === PERSON) listener()
  }
  return () => channel.close()
}

/** Marks the whole page as hidden (see `globals.css`). */
const HIDDEN_ATTRIBUTE = 'data-vault-hidden'

/**
 * Takes everything on the page off the screen, or puts it back. The whole
 * page goes, not just the screen's own content: dialogs and toasts are
 * rendered outside it, at the end of `<body>`. Only `VaultWatch`'s notice
 * stays. Nothing is unmounted, so what has been typed is still there
 * afterwards.
 */
export function hidePage(hidden: boolean): void {
  document.documentElement.toggleAttribute(HIDDEN_ATTRIBUTE, hidden)
}

/**
 * Hides the page and reads the whole document again from the server: what
 * is on the screen is for a person the session no longer works on, and
 * nothing typed here could be saved for them.
 */
export function readDocumentAgain(): void {
  hidePage(true)
  noteDocumentLeaving()
  window.location.reload()
}
