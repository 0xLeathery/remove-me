import { z } from 'zod'

// Opt-out method schema
export const optOutMethodSchema = z.enum([
  'web_form',
  'email',
  'phone',
  'mail',
  'api',
  'login_required',
])

// Broker category schema
export const brokerCategorySchema = z.enum([
  'people_search',
  'marketing',
  'financial',
  'recruitment',
  'risk_mitigation',
])

// Required info schema
export const requiredInfoSchema = z.enum([
  'name',
  'email',
  'address',
  'phone',
  'dob',
  'ssn_last4',
  'photo_id',
  'profile_url',
])

// Verification type schema
export const verificationTypeSchema = z.enum([
  'email',
  'phone',
  'captcha',
  'document',
])

// Difficulty schema
export const difficultySchema = z.enum(['easy', 'medium', 'hard'])

// Domain regex for validation
const domainRegex = /^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z]{2,})+$/

// Full broker schema matching Broker interface
export const brokerSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1, 'Broker name required').max(200, 'Broker name too long'),
  domain: z
    .string()
    .min(3, 'Domain too short')
    .max(100, 'Domain too long')
    .regex(domainRegex, 'Invalid domain format'),
  category: brokerCategorySchema,
  optOutMethod: optOutMethodSchema,
  optOutUrl: z.string().url('Invalid URL').nullable(),
  optOutEmail: z.string().email('Invalid email').nullable(),
  optOutPhone: z.string().nullable(),
  requiredInfo: z.array(requiredInfoSchema),
  verificationType: verificationTypeSchema.nullable(),
  estimatedDays: z.number().int().min(1).max(365).default(30),
  difficulty: difficultySchema,
  notes: z.string().max(2000, 'Notes too long').nullable(),
  isActive: z.boolean().default(true),
  californiaRegistered: z.boolean().default(false),
  lastVerifiedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
})

// Broker seed schema for seeding the database
export const brokerSeedSchema = z.object({
  // Required fields
  name: z.string().min(1, 'Broker name required').max(200, 'Broker name too long'),
  domain: z
    .string()
    .min(3, 'Domain too short')
    .max(100, 'Domain too long')
    .regex(domainRegex, 'Invalid domain format'),
  category: brokerCategorySchema,
  opt_out_method: optOutMethodSchema,
  required_info: z.array(requiredInfoSchema),
  // Optional fields
  opt_out_url: z.string().url('Invalid URL').optional(),
  opt_out_email: z.string().email('Invalid email').optional(),
  opt_out_phone: z.string().optional(),
  verification_type: verificationTypeSchema.optional(),
  estimated_days: z.number().int().min(1).max(365).optional(),
  difficulty: difficultySchema.optional(),
  notes: z.string().max(2000, 'Notes too long').optional(),
  california_registered: z.boolean().optional(),
})

// Broker search params schema for query validation
export const brokerSearchParamsSchema = z.object({
  query: z.string().max(200).optional(),
  category: brokerCategorySchema.optional(),
  method: optOutMethodSchema.optional(),
  difficulty: difficultySchema.optional(),
  californiaOnly: z.boolean().optional(),
  limit: z.number().int().min(1).max(100).default(20),
  offset: z.number().int().min(0).default(0),
})

// Inferred types from schemas
export type OptOutMethodInput = z.infer<typeof optOutMethodSchema>
export type BrokerCategoryInput = z.infer<typeof brokerCategorySchema>
export type RequiredInfoInput = z.infer<typeof requiredInfoSchema>
export type VerificationTypeInput = z.infer<typeof verificationTypeSchema>
export type DifficultyInput = z.infer<typeof difficultySchema>
export type BrokerInput = z.infer<typeof brokerSchema>
export type BrokerSeedInput = z.infer<typeof brokerSeedSchema>
export type BrokerSearchParamsInput = z.infer<typeof brokerSearchParamsSchema>
