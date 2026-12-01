import type { RequestKind } from '@/lib/registry/schema'

/** A detail the letter gives the broker so it can find the person's records. */
export interface LetterIdentifier {
  label: string
  value: string
}

export interface LetterInput {
  /** Reference code, for example `RM-7F3K2Q`. */
  ref: string
  /** Date of the letter as `YYYY-MM-DD`. */
  date: string
  /** The broker's legal name, or its name when no legal name is known. */
  recipientName: string
  /** Only for the post channel. One line per line. */
  postalAddress?: string
  fullName: string
  /** Where the broker should reply. */
  contactEmail: string
  /** Details to list. Defaults to the name and the contact email. */
  identifiers?: LetterIdentifier[]
  responseDays: number
  /** For a correction request: what is wrong and what it should say, in the person's words. */
  correction?: string
}

export interface Letter {
  subject: string
  body: string
}

export interface LetterTemplate {
  id: string
  version: number
  /** False until the wording has been checked against the legislation. */
  wordingVerified: boolean
  kind: RequestKind
  /** Short label for the law relied on, stored with the request. */
  legalBasis: string
  render(input: LetterInput): Letter
}
