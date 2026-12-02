'use client'

import { useActionState, useEffect } from 'react'
import { switchProfileAction, type PeopleState } from '@/app/(app)/people/actions'
import { notePersonSwitching } from '@/components/vault/browser-state'

/** Whose a request is, on a list that shows several people's: their first name, and their profile to switch to. */
export interface RequestOwner {
  profileId: string
  firstName: string
}

const initialState: PeopleState = {}

/**
 * A row of the dashboard's "Everyone" leads to a request that may be
 * another person's than the one the session works on. Following it is a
 * switch of person: this posts the same server action as the header's
 * list, with the request to open afterwards, and the server opens it only
 * if it is that person's. The request's own address names no person.
 */
export function OpenAsPerson({
  owner,
  requestId,
  label,
  className,
  children,
}: {
  owner: RequestOwner
  requestId: string
  /** The button's accessible name, when its text alone does not say which request. */
  label?: string
  className?: string
  children: React.ReactNode
}) {
  const [state, formAction, pending] = useActionState(switchProfileAction, initialState)

  // Answered with an error instead of a page: this tab is not switching any more.
  useEffect(() => {
    if (state.error) notePersonSwitching(false)
  }, [state])

  return (
    <form action={formAction} onSubmit={() => notePersonSwitching(true)} className={className ?? 'inline'}>
      <input type="hidden" name="profile" value={owner.profileId} />
      <input type="hidden" name="request" value={requestId} />
      <button
        type="submit"
        aria-label={label}
        disabled={pending}
        className="cursor-pointer text-left font-[inherit] underline underline-offset-4 disabled:opacity-60"
      >
        {children}
      </button>
      {state.error && (
        <span role="alert" className="text-destructive ml-2 text-xs">
          {state.error}
        </span>
      )}
    </form>
  )
}
