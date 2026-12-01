'use client'

import { useEffect } from 'react'
import { announceVaultClosed, vaultContentWasShown } from './browser-state'

/**
 * For the setup and unlock screens: makes sure the tab holds nothing that
 * was rendered while the vault was unlocked.
 *
 * When a link is followed after the vault has locked, the server answers
 * with a redirect and this screen appears inside the same document. The
 * earlier screens are then still in the tab's memory, and Back would show
 * them again without asking the server. Loading this screen afresh throws
 * that document away: Back and Forward then have to ask the server, which
 * sends them here.
 *
 * It also tells this browser's other tabs to check whether they are still
 * unlocked (see `VaultWatch`).
 */
export function FreshDocument() {
  useEffect(() => {
    announceVaultClosed()
    if (vaultContentWasShown()) window.location.replace(window.location.pathname)
  }, [])

  return null
}
