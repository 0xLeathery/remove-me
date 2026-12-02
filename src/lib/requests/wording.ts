/**
 * What the app may say about a letter's wording.
 *
 * "Checked against the regulator's published text" is a statement about
 * one version of one template. It holds for a request only while that
 * request still carries the words that version wrote.
 *
 * A complaint to the organisation gets a statement of its own: which
 * published template its wording is based on, and when that was read. The
 * wording was written from that template; it is not a copy of it, and the
 * app does not say it is.
 *
 * No server-only imports: the letter editor uses `wordingChanged` in the
 * browser, as the person types.
 */
import { formatLongDate } from '@/lib/dates'
import { getComplaintTemplateVersion, getTemplateVersion } from './templates'

/**
 * Whether the template version that wrote a request was checked against
 * the legislation. False for a version this app does not carry.
 */
export function wordingChecked(
  request: { templateId: string; templateVersion: number },
  rules: { wording_verified: boolean } | null
): boolean {
  const template = getTemplateVersion(request.templateId, request.templateVersion)
  return (template?.wordingVerified ?? false) && (rules?.wording_verified ?? false)
}

/**
 * Where the wording of a complaint to the organisation comes from: the
 * regulator that publishes a template for one, its page, and the day that
 * page was read.
 */
export interface ComplaintWordingSource {
  /** The regulator, by its short name where the rule pack has one: `OAIC`. */
  regulator: string
  sourceUrl: string
  /** As `YYYY-MM-DD`. */
  readOn: string
}

/** The part of a rule pack that says where the complaint's wording comes from. */
export interface ComplaintWordingRules {
  regulator: string
  regulator_complaint?: { short_name: string }
  complaint_source_url?: string
  complaint_read_on?: string
}

/**
 * What a rule pack says about a complaint's wording, or `null` when it
 * names no page or no day, or when the complaint was written by a version
 * of the template this app does not carry: the app then claims no source
 * for it.
 *
 * A complaint is not a request under a provision of the legislation, so
 * there is no legislative wording for it to be checked against. What can
 * be said is which published template it is based on.
 */
export function complaintWordingSource(
  complaint: { templateId: string; templateVersion: number },
  rules: ComplaintWordingRules | null
): ComplaintWordingSource | null {
  // As for a letter: the statement is about the version that wrote it.
  if (!getComplaintTemplateVersion(complaint.templateId, complaint.templateVersion)) return null
  if (!rules?.complaint_source_url || !rules.complaint_read_on) return null
  return {
    regulator: rules.regulator_complaint?.short_name ?? rules.regulator,
    sourceUrl: rules.complaint_source_url,
    readOn: rules.complaint_read_on,
  }
}

const NOT_LEGAL_ADVICE = 'It is not legal advice.'

/**
 * The sentence above a complaint. `changed` is true once the body is no
 * longer what the template wrote (`wordingChanged`): the published
 * template says nothing about the person's own words.
 */
export function complaintWordingNotice(source: ComplaintWordingSource | null, changed: boolean): string {
  if (!source) {
    return changed
      ? `Read your changes through before you send this complaint. ${NOT_LEGAL_ADVICE}`
      : `Read this complaint through before you send it. ${NOT_LEGAL_ADVICE}`
  }
  if (changed) {
    return `What is based on the privacy complaint template the ${source.regulator} publishes is the complaint as this app wrote it, not your changes. Read it through before you send it. ${NOT_LEGAL_ADVICE}`
  }
  return `This wording is based on the privacy complaint template the ${source.regulator} publishes (read on ${formatLongDate(source.readOn)}). ${NOT_LEGAL_ADVICE}`
}

/**
 * Whether the body is no longer what the template wrote. `templateBody` is
 * absent on requests made before it was recorded: for those it cannot be
 * told, and the answer is false.
 */
export function wordingChanged(body: string, templateBody: string | undefined): boolean {
  if (templateBody === undefined) return false
  return body.replace(/\r\n?/g, '\n') !== templateBody
}
