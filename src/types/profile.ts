// Decrypted types (used in app after decryption)

export interface Address {
  id?: string
  street1: string
  street2?: string
  city: string
  state: string // 2-letter code
  zip: string
  label?: 'home' | 'work' | 'previous' | 'other'
  isValidated?: boolean
}

export interface Phone {
  id?: string
  number: string
  type: 'mobile' | 'home' | 'work'
}

export interface Email {
  id?: string
  address: string
  type: 'personal' | 'work' | 'old'
}

export interface Profile {
  id: string
  firstName: string
  lastName: string
  middleName?: string
  addresses: Address[]
  phones: Phone[]
  emails: Email[]
  onboardingCompleted: boolean
}

export interface Document {
  id: string
  fileType: 'drivers_license' | 'passport' | 'utility_bill' | 'other'
  originalFilename: string
  uploadedAt: Date
}

// Wizard step data (partial profile during onboarding)
export interface WizardData {
  firstName?: string
  lastName?: string
  middleName?: string
  addresses?: Address[]
  phones?: Phone[]
  emails?: Email[]
}

/** Result of a save, as the profile cards and the wizard expect it. */
export interface SaveResult {
  success: boolean
  error?: string
}
