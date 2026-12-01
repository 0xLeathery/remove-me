import type { Address, Phone, Email } from '@/types/profile'
import { STORAGE_UNAVAILABLE } from './storage-unavailable'

interface UpdateResult {
  success: boolean
  error?: string
}

// Not implemented until the local vault exists; see storage-unavailable.ts.
const unavailable: UpdateResult = { success: false, error: STORAGE_UNAVAILABLE }

export async function updateName(data: {
  firstName: string
  lastName: string
  middleName?: string
}): Promise<UpdateResult> {
  void data
  return unavailable
}

export async function updateAddresses(addresses: Address[]): Promise<UpdateResult> {
  void addresses
  return unavailable
}

export async function updatePhones(phones: Phone[]): Promise<UpdateResult> {
  void phones
  return unavailable
}

export async function updateEmails(emails: Email[]): Promise<UpdateResult> {
  void emails
  return unavailable
}
