import { auApp12 } from './au-app12'
import { auApp13 } from './au-app13'
import { auApp7 } from './au-app7'
import type { LetterTemplate } from './types'

export type { Letter, LetterIdentifier, LetterInput, LetterTemplate } from './types'

/** The current version of each template. */
const templates: Record<string, LetterTemplate> = {
  [auApp7.id]: auApp7,
  [auApp12.id]: auApp12,
  [auApp13.id]: auApp13,
}

/** The letter template with this ID (as named by a rule pack), or `null`. */
export function getTemplate(id: string): LetterTemplate | null {
  return Object.hasOwn(templates, id) ? templates[id] : null
}

/**
 * The template a stored request was written with: this ID at exactly this
 * version, or `null` when the app no longer carries that version. What the
 * app says about a letter's wording must follow the version that wrote it,
 * not whatever the template says today.
 */
export function getTemplateVersion(id: string, version: number): LetterTemplate | null {
  const template = getTemplate(id)
  return template && template.version === version ? template : null
}
