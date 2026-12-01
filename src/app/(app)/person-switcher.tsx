'use client'

import { startTransition, useActionState, useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { ScriptFields } from '@/components/forms/script-fields'
import { hasUnsavedWork, notePersonSwitching } from '@/components/vault/browser-state'
import { switchProfileAction, type PeopleState } from './people/actions'

export interface PersonOption {
  id: string
  firstName: string
}

const initialState: PeopleState = {}

/**
 * The header's "whose details are these": the first name of the person the
 * session works on, and, when the vault holds more than one person, the
 * list to switch between them.
 *
 * Choosing someone posts a server action, which keeps the choice in the
 * server's memory and redirects to the same kind of page for that person.
 * Nothing about the choice is put in the address, a cookie or the
 * browser's storage. The first names come from the server-rendered page of
 * an unlocked session and are held nowhere else.
 */
export function PersonSwitcher({ people, activeId }: { people: PersonOption[]; activeId: string }) {
  const pathname = usePathname()
  const [state, formAction, pending] = useActionState(switchProfileAction, initialState)
  const [chosen, setChosen] = useState(activeId)

  // The switch has been answered (with a new page or an error): this tab may check the person again.
  useEffect(() => {
    if (!pending) notePersonSwitching(false)
  }, [pending])

  const active = people.find((person) => person.id === activeId)
  if (!active) return null

  if (people.length === 1) {
    return (
      <p className="text-sm">
        <span className="text-muted-foreground">Person: </span>
        <span data-testid="active-person" className="font-medium">
          {active.firstName}
        </span>
      </p>
    )
  }

  const switchTo = (profileId: string) => {
    if (profileId === activeId) return
    // What is typed on this page belongs to the person shown now, and goes with them.
    if (hasUnsavedWork() && !window.confirm('You have entries that are not saved. Switch person and lose them?')) {
      return
    }
    setChosen(profileId)
    const fields = new FormData()
    fields.set('profile', profileId)
    // Only which section this is, never the address: an address may name a request.
    fields.set('from', pathname.split('/')[1] ?? '')
    notePersonSwitching(true)
    startTransition(() => formAction(fields))
  }

  return (
    <form
      className="flex flex-wrap items-center gap-x-2 text-sm"
      onSubmit={(event) => {
        event.preventDefault()
        switchTo(chosen)
      }}
    >
      {/* Off until the page's scripts have loaded: the list is handled by script. */}
      <ScriptFields label="Whose details are shown" className="flex items-center gap-2">
        <label htmlFor="person-switch" className="text-muted-foreground">
          Person
        </label>
        <select
          id="person-switch"
          name="profile"
          value={pending ? chosen : activeId}
          disabled={pending}
          onChange={(event) => switchTo(event.target.value)}
          className="border-input bg-background h-8 rounded-md border px-2 text-sm font-medium"
        >
          {people.map((person) => (
            <option key={person.id} value={person.id}>
              {person.firstName}
            </option>
          ))}
        </select>
        <span data-testid="active-person" className="sr-only">
          {active.firstName}
        </span>
      </ScriptFields>
      <p role="alert" aria-live="assertive" className="text-destructive text-xs empty:hidden">
        {state.error}
      </p>
    </form>
  )
}
