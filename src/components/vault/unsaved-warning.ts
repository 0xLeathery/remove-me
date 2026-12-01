'use client'

import { useEffect } from 'react'
import { isDocumentLeaving, noteUnsavedWork } from './browser-state'

export const UNSAVED_MESSAGE = 'You have entries that are not saved. Leave this page and lose them?'

/**
 * Warns before the page is left while `unsaved` is true:
 *
 * - closing the tab, reloading, or following a link that loads a new page
 *   brings up the browser's own "leave site?" prompt;
 * - following a link inside the app (which changes the screen without
 *   loading a page) asks with `message` first.
 *
 * It does not hold the page when the app itself is leaving (the vault has
 * closed, so nothing can be saved, or the entries were just saved): see
 * `noteDocumentLeaving`. Back and Forward inside the app are not intercepted.
 */
export function useUnsavedWarning(unsaved: boolean, message: string = UNSAVED_MESSAGE): void {
  useEffect(() => {
    if (!unsaved) return

    const done = noteUnsavedWork()
    // Set once the person has agreed to leave, so they are not asked twice.
    let agreed = false

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (agreed || isDocumentLeaving()) return
      event.preventDefault()
      // Older browsers need a return value; none shows this text.
      event.returnValue = ''
    }

    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null
      if (!(anchor instanceof HTMLAnchorElement)) return
      if (anchor.target === '_blank' || anchor.hasAttribute('download')) return

      const destination = new URL(anchor.href, window.location.href)
      // Another site unloads this page: the browser's own prompt covers it.
      if (destination.origin !== window.location.origin) return
      if (destination.pathname === window.location.pathname && destination.search === window.location.search) {
        return
      }

      if (window.confirm(message)) {
        agreed = true
      } else {
        event.preventDefault()
        event.stopPropagation()
      }
    }

    window.addEventListener('beforeunload', onBeforeUnload)
    // Capture phase: before the app's own link handling.
    document.addEventListener('click', onClick, true)
    return () => {
      done()
      window.removeEventListener('beforeunload', onBeforeUnload)
      document.removeEventListener('click', onClick, true)
    }
  }, [unsaved, message])
}
