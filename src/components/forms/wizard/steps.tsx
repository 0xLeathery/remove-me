'use client'

import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { AddressesEditor } from '@/components/forms/fields/AddressField'
import { EmailsEditor } from '@/components/forms/fields/EmailField'
import { FormerNamesEditor, NameFields } from '@/components/forms/fields/NameFields'
import { PhonesEditor } from '@/components/forms/fields/PhoneField'
import { PlaceFields } from '@/components/forms/fields/PlaceFields'
import type { CountryOption } from '@/lib/countries'
import type { ProfileEntries } from '@/lib/profile/entries'
import { entriesResolver } from '@/lib/profile/resolver'
import {
  addressesSchema,
  emailsSchema,
  formerNamesSchema,
  jurisdictionSchema,
  nameSchema,
  phonesSchema,
} from '@/lib/validation/profile'
import { useWizardStore } from '@/stores/wizard-store'
import { StepFrame } from './StepFrame'

/**
 * The five entry steps of the onboarding wizard. Each holds its own form,
 * checks it with the same schema the server uses, and on Next (or Back)
 * puts its entries, as typed, into the wizard's in-memory store.
 *
 * A step is checked when Next is pressed, and after that as the marked
 * boxes are corrected. It is not checked when a box loses focus: a message
 * appearing at that moment moves the buttons under the pointer, and the
 * press on Next is lost.
 */

type NameStepValues = Pick<ProfileEntries, 'name' | 'formerNames'>
const nameStepSchema = z.object({ name: nameSchema, formerNames: formerNamesSchema })

export function NameStep() {
  const { entries, update, setStep } = useWizardStore()
  const form = useForm<NameStepValues>({
    resolver: entriesResolver(nameStepSchema),
    defaultValues: { name: entries.name, formerNames: entries.formerNames },
  })

  return (
    <StepFrame
      title="Your name"
      description="Your name as a company would hold it, and any name you used before (a maiden name, for example). A broker may still list you under an old name."
      form={form}
      onNext={(values) => {
        update(values)
        setStep(2)
      }}
    >
      <NameFields form={form} />
      <section aria-labelledby="former-names-heading" className="space-y-3">
        <h3 id="former-names-heading" className="text-sm font-semibold">
          Former names
        </h3>
        <FormerNamesEditor form={form} />
      </section>
    </StepFrame>
  )
}

type PlaceStepValues = Pick<ProfileEntries, 'place'>
const placeStepSchema = z.object({ place: jurisdictionSchema })

export function PlaceStep() {
  const { entries, update, setStep } = useWizardStore()
  const form = useForm<PlaceStepValues>({
    resolver: entriesResolver(placeStepSchema),
    defaultValues: { place: entries.place },
  })

  return (
    <StepFrame
      title="Where you live"
      description="This decides which law your requests rely on. Australia is the only country supported so far."
      form={form}
      onNext={(values) => {
        update(values)
        setStep(3)
      }}
      onBack={(values) => {
        update(values)
        setStep(1)
      }}
    >
      <PlaceFields form={form} />
    </StepFrame>
  )
}

type AddressesStepValues = Pick<ProfileEntries, 'addresses'>
const addressesStepSchema = z.object({ addresses: addressesSchema })

export function AddressesStep({ countries }: { countries: readonly CountryOption[] }) {
  const { entries, update, setStep } = useWizardStore()
  const form = useForm<AddressesStepValues>({
    resolver: entriesResolver(addressesStepSchema),
    defaultValues: { addresses: entries.addresses },
  })

  return (
    <StepFrame
      title="Addresses"
      description="Where you live now and where you lived before. Brokers often hold records under an old address. You choose later which of these each request mentions. You can leave this empty."
      form={form}
      onNext={(values) => {
        update(values)
        setStep(4)
      }}
      onBack={(values) => {
        update(values)
        setStep(2)
      }}
    >
      <AddressesEditor form={form} countries={countries} defaultCountry={entries.place.country} />
    </StepFrame>
  )
}

type PhonesStepValues = Pick<ProfileEntries, 'phones'>

export function PhonesStep() {
  const { entries, update, setStep } = useWizardStore()
  const form = useForm<PhonesStepValues>({
    // A number written without a country code belongs to the country chosen in step 2.
    resolver: entriesResolver(z.object({ phones: phonesSchema(entries.place.country) })),
    defaultValues: { phones: entries.phones },
  })

  return (
    <StepFrame
      title="Phone numbers"
      description="Numbers a broker may hold for you. Write an Australian number the usual way, for example 0491 570 156; start a number from another country with + and its country code. You can leave this empty."
      form={form}
      onNext={(values) => {
        update(values)
        setStep(5)
      }}
      onBack={(values) => {
        update(values)
        setStep(3)
      }}
    >
      <PhonesEditor form={form} />
    </StepFrame>
  )
}

type EmailsStepValues = Pick<ProfileEntries, 'emails'>
const emailsStepSchema = z.object({ emails: emailsSchema })

export function EmailsStep() {
  const { entries, update, setStep } = useWizardStore()
  const form = useForm<EmailsStepValues>({
    resolver: entriesResolver(emailsStepSchema),
    defaultValues: { emails: entries.emails },
  })

  return (
    <StepFrame
      title="Email addresses"
      description="Addresses a broker may hold for you. Choose the one brokers should reply to: your letters ask them to confirm in writing to it, and you send the letters from it."
      form={form}
      onNext={(values) => {
        update(values)
        setStep(6)
      }}
      onBack={(values) => {
        update(values)
        setStep(4)
      }}
    >
      <EmailsEditor form={form} />
    </StepFrame>
  )
}
