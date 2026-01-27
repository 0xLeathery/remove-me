// Broker types - TypeScript definitions matching database schema

// Opt-out method types
export type OptOutMethod =
  | 'web_form'
  | 'email'
  | 'phone'
  | 'mail'
  | 'api'
  | 'login_required'

// Broker category types
export type BrokerCategory =
  | 'people_search'
  | 'marketing'
  | 'financial'
  | 'recruitment'
  | 'risk_mitigation'

// Required information types for opt-out requests
export type RequiredInfo =
  | 'name'
  | 'email'
  | 'address'
  | 'phone'
  | 'dob'
  | 'ssn_last4'
  | 'photo_id'
  | 'profile_url'

// Verification types
export type VerificationType = 'email' | 'phone' | 'captcha' | 'document'

// Difficulty levels
export type Difficulty = 'easy' | 'medium' | 'hard'

// Broker interface (camelCase for TypeScript usage)
export interface Broker {
  id: string
  name: string
  domain: string
  category: BrokerCategory
  optOutMethod: OptOutMethod
  optOutUrl: string | null
  optOutEmail: string | null
  optOutPhone: string | null
  requiredInfo: RequiredInfo[]
  verificationType: VerificationType | null
  estimatedDays: number
  difficulty: Difficulty
  notes: string | null
  isActive: boolean
  californiaRegistered: boolean
  lastVerifiedAt: string | null
  createdAt: string
  updatedAt: string
}

// BrokerRow interface for database rows (snake_case column names)
export interface BrokerRow {
  id: string
  name: string
  domain: string
  category: BrokerCategory
  opt_out_method: OptOutMethod
  opt_out_url: string | null
  opt_out_email: string | null
  opt_out_phone: string | null
  required_info: RequiredInfo[]
  verification_type: VerificationType | null
  estimated_days: number
  difficulty: Difficulty
  notes: string | null
  is_active: boolean
  california_registered: boolean
  last_verified_at: string | null
  created_at: string
  updated_at: string
}

// DiscoveredBroker interface for web search results
export interface DiscoveredBroker {
  domain: string
  url: string
  title: string
  snippet: string
  foundAt: string
}

// BrokerSeedData interface for seeding the database
export interface BrokerSeedData {
  // Required fields
  name: string
  domain: string
  category: BrokerCategory
  opt_out_method: OptOutMethod
  required_info: RequiredInfo[]
  // Optional fields
  opt_out_url?: string
  opt_out_email?: string
  opt_out_phone?: string
  verification_type?: VerificationType
  estimated_days?: number
  difficulty?: Difficulty
  notes?: string
  california_registered?: boolean
}

// Fuzzy search result (includes similarity score)
export interface BrokerSearchResult extends Broker {
  similarityScore: number
}

// Utility function: convert database row to Broker (snake_case to camelCase)
export function brokerRowToBroker(row: BrokerRow): Broker {
  return {
    id: row.id,
    name: row.name,
    domain: row.domain,
    category: row.category,
    optOutMethod: row.opt_out_method,
    optOutUrl: row.opt_out_url,
    optOutEmail: row.opt_out_email,
    optOutPhone: row.opt_out_phone,
    requiredInfo: row.required_info,
    verificationType: row.verification_type,
    estimatedDays: row.estimated_days,
    difficulty: row.difficulty,
    notes: row.notes,
    isActive: row.is_active,
    californiaRegistered: row.california_registered,
    lastVerifiedAt: row.last_verified_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

// Utility function: convert Broker to database row (camelCase to snake_case)
export function brokerToBrokerRow(broker: Partial<Broker>): Partial<BrokerRow> {
  const row: Partial<BrokerRow> = {}

  if (broker.id !== undefined) row.id = broker.id
  if (broker.name !== undefined) row.name = broker.name
  if (broker.domain !== undefined) row.domain = broker.domain
  if (broker.category !== undefined) row.category = broker.category
  if (broker.optOutMethod !== undefined) row.opt_out_method = broker.optOutMethod
  if (broker.optOutUrl !== undefined) row.opt_out_url = broker.optOutUrl
  if (broker.optOutEmail !== undefined) row.opt_out_email = broker.optOutEmail
  if (broker.optOutPhone !== undefined) row.opt_out_phone = broker.optOutPhone
  if (broker.requiredInfo !== undefined) row.required_info = broker.requiredInfo
  if (broker.verificationType !== undefined) row.verification_type = broker.verificationType
  if (broker.estimatedDays !== undefined) row.estimated_days = broker.estimatedDays
  if (broker.difficulty !== undefined) row.difficulty = broker.difficulty
  if (broker.notes !== undefined) row.notes = broker.notes
  if (broker.isActive !== undefined) row.is_active = broker.isActive
  if (broker.californiaRegistered !== undefined) row.california_registered = broker.californiaRegistered
  if (broker.lastVerifiedAt !== undefined) row.last_verified_at = broker.lastVerifiedAt
  if (broker.createdAt !== undefined) row.created_at = broker.createdAt
  if (broker.updatedAt !== undefined) row.updated_at = broker.updatedAt

  return row
}
