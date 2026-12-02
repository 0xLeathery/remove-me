'use client'

import { z } from 'zod'
import {
  saveAddressesAction,
  saveEmailsAction,
  saveFormerNamesAction,
  saveJurisdictionAction,
  saveNameAction,
  savePhonesAction,
} from '@/app/(app)/profile/actions'
import { AddressesEditor } from '@/components/forms/fields/AddressField'
import { EmailsEditor } from '@/components/forms/fields/EmailField'
import { FormerNamesEditor, NameFields } from '@/components/forms/fields/NameFields'
import { PhonesEditor } from '@/components/forms/fields/PhoneField'
import { PlaceFields } from '@/components/forms/fields/PlaceFields'
import type { CountryOption } from '@/lib/countries'
import type { ProfileEntries } from '@/lib/profile/entries'
import {
  addressesSchema,
  emailsSchema,
  formerNamesSchema,
  jurisdictionSchema,
  nameSchema,
  phonesSchema,
} from '@/lib/validation/profile'
import { AddressList, EmailList, FormerNameList, NameSummary, PhoneList, PlaceSummary } from './details'
import { ProfileCard } from './ProfileCard'

/**
 * The sections of the profile page. Each shows what is stored and edits it
 * through its own server action (`src/app/(app)/profile/actions.ts`).
 */

const nameCardSchema = z.object({ name: nameSchema })

export function NameCard({ name }: Pick<ProfileEntries, 'name'>) {
  return (
    <ProfileCard
      title="Name"
      values={{ name }}
      schema={nameCardSchema}
      section="name"
      save={(values, mark) => saveNameAction(values.name, mark)}
      view={<NameSummary name={name} />}
      edit={(form) => <NameFields form={form} />}
    />
  )
}

const formerNamesCardSchema = z.object({ formerNames: formerNamesSchema })

export function FormerNamesCard({ formerNames }: Pick<ProfileEntries, 'formerNames'>) {
  return (
    <ProfileCard
      title="Former names"
      description="Names you used before. A broker may still list you under one."
      values={{ formerNames }}
      schema={formerNamesCardSchema}
      section="formerNames"
      save={(values, mark) => saveFormerNamesAction(values.formerNames, mark)}
      view={<FormerNameList names={formerNames} />}
      edit={(form) => <FormerNamesEditor form={form} />}
    />
  )
}

const placeCardSchema = z.object({ place: jurisdictionSchema })

export function PlaceCard({ place }: Pick<ProfileEntries, 'place'>) {
  return (
    <ProfileCard
      title="Where you live"
      description="Decides which law your requests rely on."
      values={{ place }}
      schema={placeCardSchema}
      section="place"
      save={(values, mark) => saveJurisdictionAction(values.place, mark)}
      view={<PlaceSummary place={place} />}
      edit={(form) => <PlaceFields form={form} />}
    />
  )
}

const addressesCardSchema = z.object({ addresses: addressesSchema })

export function AddressesCard({
  addresses,
  countries,
  defaultCountry,
}: Pick<ProfileEntries, 'addresses'> & {
  countries: readonly CountryOption[]
  /** The country a new address starts with: the profile's. */
  defaultCountry: string
}) {
  return (
    <ProfileCard
      title="Addresses"
      values={{ addresses }}
      schema={addressesCardSchema}
      section="addresses"
      save={(values, mark) => saveAddressesAction(values.addresses, mark)}
      view={<AddressList addresses={addresses} countries={countries} />}
      edit={(form) => <AddressesEditor form={form} countries={countries} defaultCountry={defaultCountry} />}
    />
  )
}

export function PhonesCard({
  phones,
  defaultCountry,
}: Pick<ProfileEntries, 'phones'> & {
  /** The country a number written without a country code belongs to: the profile's. */
  defaultCountry: string
}) {
  return (
    <ProfileCard
      title="Phone numbers"
      description="Write an Australian number the usual way; start a number from another country with + and its country code."
      values={{ phones }}
      schema={z.object({ phones: phonesSchema(defaultCountry) })}
      section="phones"
      save={(values, mark) => savePhonesAction(values.phones, mark)}
      view={<PhoneList phones={phones} />}
      edit={(form) => <PhonesEditor form={form} />}
    />
  )
}

const emailsCardSchema = z.object({ emails: emailsSchema })

export function EmailsCard({ emails }: Pick<ProfileEntries, 'emails'>) {
  return (
    <ProfileCard
      title="Email addresses"
      description="One of them is the address brokers reply to. You send your letters from it."
      values={{ emails }}
      schema={emailsCardSchema}
      section="emails"
      save={(values, mark) => saveEmailsAction(values.emails, mark)}
      view={<EmailList emails={emails} />}
      edit={(form) => <EmailsEditor form={form} />}
    />
  )
}
