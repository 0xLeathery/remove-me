/**
 * What the app says about a letter's wording, above the letter.
 *
 * - `checked`: the template version that wrote it was checked against the
 *   regulator's published text, and the body is still what it wrote.
 * - `unchecked`: that version was not checked, or this app no longer
 *   carries it.
 * - `changed`: the person has edited the body. The check said nothing
 *   about their words, so the app stops claiming it.
 *
 * A complaint to the organisation has its own notice,
 * `ComplaintWordingNotice`: it is not a request under a provision of the
 * legislation, so there is no legislative wording to check it against.
 *
 * No hooks and no server-only imports: the page renders it for a sent
 * letter, the editor renders it again as the person types.
 */
import { complaintWordingNotice, type ComplaintWordingSource } from '@/lib/requests/wording'

export type WordingNoticeState = 'checked' | 'unchecked' | 'changed'

interface WordingNoticeProps {
  state: WordingNoticeState
  /** When the wording was checked, written out (`1 December 2026`). */
  checkedOn?: string
  /** The rule pack's own notice, for example "This is not legal advice." */
  notice?: string
  /**
   * With `changed`: whether the wording the app wrote had been checked at
   * all. False for a template nobody has checked, so that the notice does
   * not speak of a check that was never made. Default true.
   */
  everChecked?: boolean
}

const amber =
  'max-w-2xl rounded-lg border border-yellow-300 bg-yellow-50 p-4 text-sm text-yellow-900 dark:border-yellow-800 dark:bg-yellow-950 dark:text-yellow-100'

export function WordingNotice({ state, checkedOn, notice, everChecked = true }: WordingNoticeProps) {
  if (state === 'changed' && !everChecked) {
    return (
      <p role="note" data-testid="changed-wording-notice" className={amber}>
        <strong>You have changed the wording.</strong> The wording this app wrote had not been checked
        against the legislation either. Read it through before you send it. {notice}
      </p>
    )
  }

  if (state === 'changed') {
    return (
      <p role="note" data-testid="changed-wording-notice" className={amber}>
        <strong>You have changed the wording.</strong> The check against the regulator&apos;s
        published text covered the letter as this app wrote it, not your changes. Read it through
        before you send it. {notice}
      </p>
    )
  }

  if (state === 'checked') {
    return (
      <p role="note" data-testid="wording-notice" className="text-muted-foreground max-w-2xl rounded-lg border p-4 text-sm">
        The wording was checked against the regulator&apos;s published text
        {checkedOn ? ` on ${checkedOn}` : ''}. It has not been reviewed by a lawyer. Read it before you
        send it and change anything that does not fit. {notice}
      </p>
    )
  }

  return (
    <p role="note" data-testid="draft-wording-notice" className={amber}>
      <strong>Draft wording, not yet checked against the legislation.</strong> Read it before you
      send it and change anything that does not fit. {notice}
    </p>
  )
}

interface ComplaintWordingNoticeProps {
  /** Where the wording comes from, from the rule pack. `null` when the pack does not say. */
  source: ComplaintWordingSource | null
  /** True once the body is no longer what the template wrote. */
  changed: boolean
}

/**
 * What the app says above a complaint to the organisation: which published
 * template the wording is based on, with the page it was read from, and
 * that it is not legal advice. Once the person edits the wording, the usual
 * "You have changed the wording" notice takes its place.
 */
export function ComplaintWordingNotice({ source, changed }: ComplaintWordingNoticeProps) {
  const link = source && (
    <>
      {' '}
      <a href={source.sourceUrl} target="_blank" rel="noreferrer noopener" className="underline underline-offset-4">
        The {source.regulator}’s page it was read from
      </a>{' '}
      (opens in a new tab).
    </>
  )

  if (changed) {
    return (
      <p role="note" data-testid="changed-wording-notice" className={amber}>
        <strong>You have changed the wording.</strong> {complaintWordingNotice(source, true)}
        {link}
      </p>
    )
  }

  return (
    <p
      role="note"
      data-testid="complaint-wording-notice"
      className="text-muted-foreground max-w-2xl rounded-lg border p-4 text-sm"
    >
      {complaintWordingNotice(source, false)}
      {link}
    </p>
  )
}
