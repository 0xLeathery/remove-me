import { zodResolver } from '@hookform/resolvers/zod'
import type { FieldValues, Resolver } from 'react-hook-form'
import type { z } from 'zod'

/**
 * A react-hook-form resolver that checks a form with one of the profile
 * schemas but leaves the form's values as typed. The schemas transform
 * (trim, E.164...); the forms keep what the person wrote and send that to
 * the server, which runs the same schema and stores its output.
 */
export function entriesResolver<Entries extends FieldValues>(
  schema: z.ZodType<unknown, Entries>
): Resolver<Entries> {
  return zodResolver(schema, undefined, { raw: true }) as unknown as Resolver<Entries>
}
