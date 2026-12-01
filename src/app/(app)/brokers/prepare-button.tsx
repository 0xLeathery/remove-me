'use client'

import { useActionState } from 'react'
import { Button } from '@/components/ui/button'
import { prepareRequestAction, type PrepareState } from './actions'

const initialState: PrepareState = {}

export function PrepareButton({ slug, brokerName }: { slug: string; brokerName: string }) {
  const [state, formAction, pending] = useActionState(prepareRequestAction, initialState)

  return (
    <form action={formAction} className="space-y-2">
      <input type="hidden" name="slug" value={slug} />
      <Button type="submit" disabled={pending} aria-label={`Prepare request for ${brokerName}`}>
        {pending ? 'Preparing…' : 'Prepare request'}
      </Button>
      <p role="alert" aria-live="assertive" className="text-destructive text-sm empty:hidden">
        {state.error}
      </p>
    </form>
  )
}
