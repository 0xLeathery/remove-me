'use client'

import { FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form'
import { COUNTRIES, regionsOf } from '@/lib/jurisdictions'
import { selectClass, type AnyForm } from './shared'

/**
 * The country and the state or territory the person lives in, which decide
 * the law their requests rely on. The form holds them under `place`.
 */
export function PlaceFields({ form }: { form: AnyForm }) {
  const code = form.watch('place.country') as string
  const country = COUNTRIES.find((item) => item.code === code) ?? COUNTRIES[0]

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <FormField
        control={form.control}
        name="place.country"
        render={({ field }) => (
          <FormItem>
            <FormLabel>Country</FormLabel>
            <FormControl>
              <select className={selectClass} {...field}>
                {COUNTRIES.map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.name}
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
        name="place.region"
        render={({ field }) => (
          <FormItem>
            <FormLabel>{country.regionLabel}</FormLabel>
            <FormControl>
              <select className={selectClass} {...field}>
                <option value="">Choose…</option>
                {regionsOf(country.code).map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.name}
                  </option>
                ))}
              </select>
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
    </div>
  )
}
