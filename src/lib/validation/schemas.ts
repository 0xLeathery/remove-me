import { z } from 'zod'

// Address schema with validation
export const addressSchema = z.object({
  id: z.string().uuid().optional(),
  street1: z.string().min(1, 'Street address required'),
  street2: z.string().optional(),
  city: z.string().min(1, 'City required'),
  state: z.string().length(2, 'Use 2-letter state code'),
  zip: z.string().regex(/^\d{5}(-\d{4})?$/, 'Invalid ZIP code'),
  label: z.enum(['home', 'work', 'previous', 'other']).optional(),
  isValidated: z.boolean().optional(),
})

// Phone schema with validation
export const phoneSchema = z.object({
  id: z.string().uuid().optional(),
  number: z.string().regex(/^\+?1?\d{10,14}$/, 'Invalid phone number'),
  type: z.enum(['mobile', 'home', 'work']),
})

// Email schema with validation
export const emailSchema = z.object({
  id: z.string().uuid().optional(),
  address: z.string().email('Invalid email address'),
  type: z.enum(['personal', 'work', 'old']),
})

// Profile schema with limits from CONTEXT.md
export const profileSchema = z.object({
  id: z.string().uuid(),
  firstName: z.string().min(1, 'First name required'),
  lastName: z.string().min(1, 'Last name required'),
  middleName: z.string().optional(),
  addresses: z.array(addressSchema).max(5, 'Maximum 5 addresses'),
  phones: z.array(phoneSchema).max(3, 'Maximum 3 phone numbers'),
  emails: z.array(emailSchema).max(3, 'Maximum 3 email addresses'),
  onboardingCompleted: z.boolean(),
})

// Wizard data schema (partial profile during onboarding)
export const wizardDataSchema = z.object({
  firstName: z.string().min(1, 'First name required').optional(),
  lastName: z.string().min(1, 'Last name required').optional(),
  middleName: z.string().optional(),
  addresses: z.array(addressSchema).max(5, 'Maximum 5 addresses').optional(),
  phones: z.array(phoneSchema).max(3, 'Maximum 3 phone numbers').optional(),
  emails: z.array(emailSchema).max(3, 'Maximum 3 email addresses').optional(),
})

// Document schema
export const documentSchema = z.object({
  id: z.string().uuid(),
  fileType: z.enum(['drivers_license', 'passport', 'utility_bill', 'other']),
  originalFilename: z.string(),
  uploadedAt: z.date(),
})

// Inferred types from schemas
export type AddressInput = z.infer<typeof addressSchema>
export type PhoneInput = z.infer<typeof phoneSchema>
export type EmailInput = z.infer<typeof emailSchema>
export type ProfileInput = z.infer<typeof profileSchema>
export type WizardDataInput = z.infer<typeof wizardDataSchema>
export type DocumentInput = z.infer<typeof documentSchema>
