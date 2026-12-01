'use client'

import { useFieldArray } from 'react-hook-form'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import type { CountryOption } from '@/lib/countries'
import { regionsOf } from '@/lib/jurisdictions'
import { emptyAddress } from '@/lib/profile/entries'
import { ADDRESS_LABELS, PROFILE_LIMITS, type AddressLabel } from '@/lib/profile/types'
import { ListError, Row, selectClass, type AnyForm } from './shared'

export const ADDRESS_LABEL_NAMES: Record<AddressLabel, string> = {
  home: 'Home',
  work: 'Work',
  previous: 'Previous',
  other: 'Other',
}

interface AddressFieldProps {
  index: number
  form: AnyForm
  /** Every country with its name, from the server. */
  countries: readonly CountryOption[]
  onRemove: () => void
}

/**
 * One address. For Australia the state or territory is chosen from the
 * list and the postcode has four digits; for any other country both are
 * free text and may be left empty.
 */
function AddressField({ index, form, countries, onRemove }: AddressFieldProps) {
  const base = `addresses.${index}`
  const australian = form.watch(`${base}.country`) === 'AU'

  return (
    <Row legend={`Address ${index + 1}`} onRemove={onRemove}>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          control={form.control}
          name={`${base}.label`}
          render={({ field }) => (
            <FormItem>
              <FormLabel>Type</FormLabel>
              <FormControl>
                <select className={selectClass} {...field}>
                  {ADDRESS_LABELS.map((label) => (
                    <option key={label} value={label}>
                      {ADDRESS_LABEL_NAMES[label]}
                    </option>
                  ))}
                </select>
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name={`${base}.country`}
          render={({ field }) => (
            <FormItem>
              <FormLabel>Country</FormLabel>
              <FormControl>
                <select
                  className={selectClass}
                  {...field}
                  onChange={(event) => {
                    field.onChange(event)
                    // A state code means nothing in another country, and the other way round.
                    form.setValue(`${base}.region`, '', { shouldDirty: true })
                    form.clearErrors([`${base}.region`, `${base}.postcode`])
                  }}
                >
                  {countries.map((country) => (
                    <option key={country.code} value={country.code}>
                      {country.name}
                    </option>
                  ))}
                </select>
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
      </div>

      <FormField
        control={form.control}
        name={`${base}.line1`}
        render={({ field }) => (
          <FormItem>
            <FormLabel>Street address</FormLabel>
            <FormControl>
              <Input autoComplete="off" {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name={`${base}.line2`}
        render={({ field }) => (
          <FormItem>
            <FormLabel>Second line (optional)</FormLabel>
            <FormControl>
              <Input autoComplete="off" {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <FormField
          control={form.control}
          name={`${base}.locality`}
          render={({ field }) => (
            <FormItem>
              <FormLabel>Suburb, town or city</FormLabel>
              <FormControl>
                <Input autoComplete="off" {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name={`${base}.region`}
          render={({ field }) => (
            <FormItem>
              <FormLabel>{australian ? 'State or territory' : 'State, province or region (optional)'}</FormLabel>
              <FormControl>
                {australian ? (
                  <select className={selectClass} {...field}>
                    <option value="">Choose…</option>
                    {regionsOf('AU').map((region) => (
                      <option key={region.code} value={region.code}>
                        {region.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <Input autoComplete="off" {...field} />
                )}
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name={`${base}.postcode`}
          render={({ field }) => (
            <FormItem>
              <FormLabel>{australian ? 'Postcode' : 'Postcode (optional)'}</FormLabel>
              <FormControl>
                <Input autoComplete="off" inputMode={australian ? 'numeric' : 'text'} {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
      </div>
    </Row>
  )
}

interface AddressesEditorProps {
  form: AnyForm
  countries: readonly CountryOption[]
  /** The country a new address starts with. */
  defaultCountry: string
}

/** The list of addresses. The form holds them under `addresses`. */
export function AddressesEditor({ form, countries, defaultCountry }: AddressesEditorProps) {
  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'addresses', keyName: 'key' })
  const limit = PROFILE_LIMITS.addresses

  return (
    <div className="space-y-4">
      {fields.length === 0 && <p className="text-muted-foreground text-sm">No addresses.</p>}
      {fields.map((field, index) => (
        <AddressField
          key={field.key}
          index={index}
          form={form}
          countries={countries}
          onRemove={() => remove(index)}
        />
      ))}
      <ListError form={form} name="addresses" />
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => append(emptyAddress(defaultCountry))}
        disabled={fields.length >= limit}
      >
        <Plus aria-hidden="true" />
        Add an address ({fields.length} of {limit})
      </Button>
    </div>
  )
}
