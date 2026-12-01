'use client'

import { useSyncExternalStore } from 'react'
import { todayIso } from '@/lib/dates'

const subscribe = () => () => {}

/**
 * Today's date on the person's own device, as `YYYY-MM-DD`.
 *
 * The server's "today" can be a day off: a container runs in UTC, up to a
 * day behind someone in Australia. Forms that date something (a letter, the
 * day it was sent) send this along, and the server accepts it when it is
 * within a day of its own date.
 *
 * @param serverToday what the server rendered, used until the page's
 *   scripts have taken over (and in the server's HTML)
 */
export function useToday(serverToday: string): string {
  return useSyncExternalStore(
    subscribe,
    () => todayIso(),
    () => serverToday
  )
}
