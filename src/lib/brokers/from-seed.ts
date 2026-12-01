import { seedBrokers } from './seed-data'
import type { Broker } from './types'

/**
 * Temporary source for the broker list: the original US seed data, served
 * from memory. None of it has been verified. The registry (roadmap M2)
 * replaces this file.
 */
export function getSeedBrokers(): Broker[] {
  return seedBrokers.map((seed) => ({
    id: seed.domain,
    name: seed.name,
    domain: seed.domain,
    category: seed.category,
    optOutMethod: seed.opt_out_method,
    optOutUrl: seed.opt_out_url ?? null,
    optOutEmail: seed.opt_out_email ?? null,
    optOutPhone: seed.opt_out_phone ?? null,
    requiredInfo: seed.required_info,
    verificationType: seed.verification_type ?? null,
    estimatedDays: seed.estimated_days ?? 14,
    difficulty: seed.difficulty ?? 'medium',
    notes: seed.notes ?? null,
    isActive: true,
    californiaRegistered: seed.california_registered ?? false,
    lastVerifiedAt: null,
    createdAt: '',
    updatedAt: '',
  }))
}
