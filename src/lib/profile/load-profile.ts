/**
 * Profile load module - fetches and decrypts profile data from Supabase.
 * All PII is decrypted client-side after retrieval.
 */

import { decrypt } from '@/lib/crypto/encryption'
import { deriveKey } from '@/lib/crypto/key-derivation'
import { createClient } from '@/lib/supabase/client'
import type { Profile, Address, Phone, Email } from '@/types/profile'
import type { ProfileRow, AddressRow, PhoneRow, EmailRow } from '@/types/database'

interface LoadProfileResult {
  profile: Profile | null
  error?: string
}

/**
 * Derives the encryption key for a user based on their ID and stored salt.
 * The salt is retrieved from the profiles table.
 *
 * @param userId - The user's Supabase auth ID
 * @param salt - Base64-encoded salt from profiles table
 * @returns CryptoKey for decryption
 */
async function getEncryptionKey(userId: string, salt: string): Promise<CryptoKey> {
  // Decode the base64 salt
  const saltBytes = Uint8Array.from(atob(salt), (c) => c.charCodeAt(0))

  // Derive key using user ID as passphrase (consistent across sessions)
  return deriveKey(userId, saltBytes)
}

/**
 * Decrypts profile name fields.
 */
async function decryptNameFields(
  profileRow: ProfileRow,
  key: CryptoKey
): Promise<{ firstName: string; lastName: string; middleName?: string }> {
  // Decrypt first name
  const firstName = profileRow.first_name && profileRow.first_name_iv
    ? await decrypt({ ciphertext: profileRow.first_name, iv: profileRow.first_name_iv }, key)
    : ''

  // Decrypt last name
  const lastName = profileRow.last_name && profileRow.last_name_iv
    ? await decrypt({ ciphertext: profileRow.last_name, iv: profileRow.last_name_iv }, key)
    : ''

  // Decrypt middle name if present
  let middleName: string | undefined
  if (profileRow.middle_name && profileRow.middle_name_iv) {
    middleName = await decrypt({ ciphertext: profileRow.middle_name, iv: profileRow.middle_name_iv }, key)
  }

  return { firstName, lastName, middleName }
}

/**
 * Decrypts an address row.
 */
async function decryptAddress(row: AddressRow, key: CryptoKey): Promise<Address> {
  const decrypted = await decrypt({ ciphertext: row.encrypted_data, iv: row.iv }, key)
  const addressData = JSON.parse(decrypted)

  return {
    id: row.id,
    street1: addressData.street1,
    street2: addressData.street2,
    city: addressData.city,
    state: addressData.state,
    zip: addressData.zip,
    label: row.label as Address['label'],
    isValidated: row.is_validated,
  }
}

/**
 * Decrypts a phone row.
 */
async function decryptPhone(row: PhoneRow, key: CryptoKey): Promise<Phone> {
  const decrypted = await decrypt({ ciphertext: row.encrypted_data, iv: row.iv }, key)

  return {
    id: row.id,
    number: decrypted,
    type: row.type as Phone['type'],
  }
}

/**
 * Decrypts an email row.
 */
async function decryptEmail(row: EmailRow, key: CryptoKey): Promise<Email> {
  const decrypted = await decrypt({ ciphertext: row.encrypted_data, iv: row.iv }, key)

  return {
    id: row.id,
    address: decrypted,
    type: row.type as Email['type'],
  }
}

/**
 * Loads and decrypts the user's profile from Supabase.
 *
 * This function:
 * 1. Gets the current authenticated user
 * 2. Fetches the encrypted profile row
 * 3. Derives the decryption key from user ID + salt
 * 4. Decrypts all personal data
 * 5. Fetches and decrypts addresses, phones, emails
 * 6. Returns assembled Profile object
 *
 * @returns LoadProfileResult with profile or error
 */
export async function loadProfile(): Promise<LoadProfileResult> {
  const supabase = createClient()

  try {
    // Get current user
    const { data: { user }, error: userError } = await supabase.auth.getUser()
    if (userError || !user) {
      return { profile: null, error: 'Not authenticated' }
    }

    // Fetch profile row with encryption_salt
    const { data: profileRow, error: profileError } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .single()

    if (profileError || !profileRow) {
      return { profile: null, error: 'Profile not found' }
    }

    const typedProfileRow = profileRow as ProfileRow

    if (!typedProfileRow.encryption_salt) {
      return { profile: null, error: 'Profile missing encryption salt' }
    }

    // Derive encryption key
    const encryptionKey = await getEncryptionKey(user.id, typedProfileRow.encryption_salt)

    // Decrypt name fields
    const { firstName, lastName, middleName } = await decryptNameFields(typedProfileRow, encryptionKey)

    // Fetch and decrypt addresses
    const { data: addressRows, error: addressError } = await supabase
      .from('addresses')
      .select('*')
      .eq('profile_id', user.id)
      .order('created_at', { ascending: true })

    if (addressError) {
      console.error('Address fetch error:', addressError)
    }

    const addresses: Address[] = []
    if (addressRows) {
      for (const row of addressRows as AddressRow[]) {
        try {
          const address = await decryptAddress(row, encryptionKey)
          addresses.push(address)
        } catch (e) {
          console.error('Address decryption error:', e)
        }
      }
    }

    // Fetch and decrypt phones
    const { data: phoneRows, error: phoneError } = await supabase
      .from('phones')
      .select('*')
      .eq('profile_id', user.id)
      .order('created_at', { ascending: true })

    if (phoneError) {
      console.error('Phone fetch error:', phoneError)
    }

    const phones: Phone[] = []
    if (phoneRows) {
      for (const row of phoneRows as PhoneRow[]) {
        try {
          const phone = await decryptPhone(row, encryptionKey)
          phones.push(phone)
        } catch (e) {
          console.error('Phone decryption error:', e)
        }
      }
    }

    // Fetch and decrypt emails
    const { data: emailRows, error: emailError } = await supabase
      .from('emails')
      .select('*')
      .eq('profile_id', user.id)
      .order('created_at', { ascending: true })

    if (emailError) {
      console.error('Email fetch error:', emailError)
    }

    const emails: Email[] = []
    if (emailRows) {
      for (const row of emailRows as EmailRow[]) {
        try {
          const email = await decryptEmail(row, encryptionKey)
          emails.push(email)
        } catch (e) {
          console.error('Email decryption error:', e)
        }
      }
    }

    // Assemble and return Profile object
    const profile: Profile = {
      id: user.id,
      firstName,
      lastName,
      middleName,
      addresses,
      phones,
      emails,
      onboardingCompleted: typedProfileRow.onboarding_completed,
    }

    return { profile }
  } catch (error) {
    console.error('Load profile error:', error)
    return {
      profile: null,
      error: error instanceof Error ? error.message : 'Unknown error occurred',
    }
  }
}
