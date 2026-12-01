'use client'

import { useSyncExternalStore } from 'react'

const subscribe = () => () => {}

/**
 * False in the server's HTML and until the page's scripts have taken over,
 * true afterwards. A form that is handled only by script keeps its submit
 * button off until then: submitted earlier, the browser would send it
 * itself, as a plain page request.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false
  )
}
