import { isSealedValueError, type SealedTable } from '@/lib/vault'

/**
 * What kind of thing a sealed value is, by the table it is stored in, in
 * the words a page uses when one does not open. A page that only said
 * "this request cannot be read" said it of a damaged address too.
 */
export const UNREADABLE: Record<SealedTable, { kind: string; title: string; what: string; it: string }> = {
  identifiers: {
    kind: 'detail',
    title: 'One of this person’s details cannot be read',
    what: 'A detail stored in this profile (an address, a phone number, an email address or a former name)',
    it: 'the detail',
  },
  profiles: {
    kind: 'name',
    title: 'A person’s name cannot be read',
    what: 'The name stored for a person in this vault',
    it: 'the name',
  },
  requests: {
    kind: 'request',
    title: 'A request cannot be read',
    what: 'The stored content of a request (its letter, who it went to and what it disclosed)',
    it: 'the request',
  },
  request_events: {
    kind: 'request',
    title: 'A note on a request cannot be read',
    what: 'A note stored with a request’s history',
    it: 'the note',
  },
  settings: {
    kind: 'record',
    title: 'The record of other actions cannot be read',
    what: 'The record of which one-off actions this person has done',
    it: 'the record',
  },
}

/**
 * Shown in place of a page when a sealed value it needs does not open: it
 * says which kind of thing could not be read (a detail, a person's name, a
 * request, a record), that the rest of the vault is not affected, and what
 * can be done. It names nobody and shows nothing from the vault.
 *
 * A request's own pages have a fuller notice for a request that cannot be
 * read (`requests/[id]/unreadable-request.tsx`); this one serves every
 * other case, and those pages when what failed was not the request.
 */
export function UnreadableValue({ table }: { table: SealedTable }) {
  const { kind, title, what, it } = UNREADABLE[table]
  return (
    <section aria-labelledby="page-heading">
      <h1 id="page-heading" className="text-2xl font-bold tracking-tight">
        {title}
      </h1>
      <div
        role="alert"
        data-testid="value-unreadable"
        data-kind={kind}
        className="mt-6 max-w-2xl rounded-lg border border-yellow-300 bg-yellow-50 p-4 text-sm text-yellow-900 dark:border-yellow-800 dark:bg-yellow-950 dark:text-yellow-100"
      >
        <p>
          <strong>{what} could not be opened with this vault’s key.</strong> The part of the file that
          holds it has been damaged, or was changed outside this app. This page needs it, so the page
          is not shown.
        </p>
        <p className="mt-2">
          <strong>The rest of the vault is not affected.</strong> Every value is stored separately,
          and the other pages open as usual. Nothing was changed by showing this notice.
        </p>
        <p className="mt-2">
          If you have a backup from before this happened, {it} is readable there. To look at one,
          restore it on an install of this app that has no vault.
        </p>
      </div>
    </section>
  )
}

/**
 * Renders a page, and the notice above in its place when a sealed value
 * turns out not to open while the page is being put together. Every other
 * error (a redirect to the unlock screen, "not found", a real fault)
 * passes through untouched.
 */
export async function orUnreadableValue(render: () => Promise<React.ReactNode>): Promise<React.ReactNode> {
  try {
    return await render()
  } catch (error) {
    if (!isSealedValueError(error)) throw error
    return <UnreadableValue table={error.table} />
  }
}
