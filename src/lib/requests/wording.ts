/**
 * What the app may say about a letter's wording.
 *
 * "Checked against the regulator's published text" is a statement about
 * one version of one template. It holds for a request only while that
 * request still carries the words that version wrote.
 *
 * No server-only imports: the letter editor uses `wordingChanged` in the
 * browser, as the person types.
 */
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
 * The same for a complaint to the organisation: whether the version of the
 * complaint template that wrote it was checked against the legislation.
 */
export function complaintWordingChecked(
  complaint: { templateId: string; templateVersion: number },
  rules: { wording_verified: boolean } | null
): boolean {
  const template = getComplaintTemplateVersion(complaint.templateId, complaint.templateVersion)
  return (template?.wordingVerified ?? false) && (rules?.wording_verified ?? false)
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
