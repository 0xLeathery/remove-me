'use client'

import { useActionState, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { COUNTRIES, regionsOf } from '@/lib/jurisdictions'
import { saveProfileAction, type ProfileField, type ProfileState } from './actions'

export interface ProfileFormValues {
  firstName: string
  lastName: string
  email: string
  country: string
  region: string
}

const initialState: ProfileState = {}

const selectClass =
  'border-input focus-visible:border-ring focus-visible:ring-ring/50 h-9 w-full rounded-md border bg-transparent px-3 py-1 text-base shadow-xs outline-none focus-visible:ring-[3px] md:text-sm'

/**
 * The M1 profile: name, one contact email, country and region. The values
 * live only in this component's memory and in the request that saves them.
 */
export function ProfileForm({ initial }: { initial: ProfileFormValues }) {
  const [state, formAction, pending] = useActionState(saveProfileAction, initialState)
  const [values, setValues] = useState(initial)
  const [dirty, setDirty] = useState(false)

  const set = (name: ProfileField) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setValues((current) => ({ ...current, [name]: event.target.value }))
    setDirty(true)
  }

  const country = COUNTRIES.find((item) => item.code === values.country) ?? COUNTRIES[0]
  const errors = state.fieldErrors ?? {}
  const describedBy = (name: ProfileField) => (errors[name] ? `${name}-error` : undefined)
  const fieldError = (name: ProfileField) =>
    errors[name] ? (
      <p id={`${name}-error`} className="text-destructive text-xs">
        {errors[name]}
      </p>
    ) : null

  return (
    <form
      action={(formData) => {
        setDirty(false)
        formAction(formData)
      }}
      className="mt-6 max-w-xl space-y-4"
      noValidate
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="firstName">First name</Label>
          <Input
            id="firstName"
            name="firstName"
            autoComplete="off"
            value={values.firstName}
            onChange={set('firstName')}
            aria-invalid={errors.firstName ? true : undefined}
            aria-describedby={describedBy('firstName')}
          />
          {fieldError('firstName')}
        </div>
        <div className="space-y-2">
          <Label htmlFor="lastName">Last name</Label>
          <Input
            id="lastName"
            name="lastName"
            autoComplete="off"
            value={values.lastName}
            onChange={set('lastName')}
            aria-invalid={errors.lastName ? true : undefined}
            aria-describedby={describedBy('lastName')}
          />
          {fieldError('lastName')}
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="email">Contact email</Label>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="off"
          value={values.email}
          onChange={set('email')}
          aria-invalid={errors.email ? true : undefined}
          aria-describedby={errors.email ? 'email-hint email-error' : 'email-hint'}
        />
        <p id="email-hint" className="text-muted-foreground text-xs">
          The address brokers should reply to. Letters ask them to confirm in writing to it.
        </p>
        {fieldError('email')}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="country">Country</Label>
          <select id="country" name="country" className={selectClass} value={country.code} onChange={set('country')}>
            {COUNTRIES.map((item) => (
              <option key={item.code} value={item.code}>
                {item.name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="region">{country.regionLabel}</Label>
          <select
            id="region"
            name="region"
            className={selectClass}
            value={values.region}
            onChange={set('region')}
            aria-invalid={errors.region ? true : undefined}
            aria-describedby={describedBy('region')}
          >
            <option value="">Choose…</option>
            {regionsOf(country.code).map((item) => (
              <option key={item.code} value={item.code}>
                {item.name}
              </option>
            ))}
          </select>
          {fieldError('region')}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-4 pt-2">
        <Button type="submit" disabled={pending}>
          {pending ? 'Saving…' : 'Save profile'}
        </Button>
        <p role="status" aria-live="polite" className="text-sm">
          {!pending && !dirty && state.saved ? 'Profile saved.' : ''}
        </p>
        <p role="alert" aria-live="assertive" className="text-destructive text-sm">
          {!pending && !dirty ? state.error : ''}
        </p>
      </div>
    </form>
  )
}
