import { auApp7 } from './au-app7'
import type { LetterTemplate } from './types'

export type { Letter, LetterIdentifier, LetterInput, LetterTemplate } from './types'

const templates: Record<string, LetterTemplate> = {
  [auApp7.id]: auApp7,
}

/** The letter template with this ID (as named by a rule pack), or `null`. */
export function getTemplate(id: string): LetterTemplate | null {
  return Object.hasOwn(templates, id) ? templates[id] : null
}
