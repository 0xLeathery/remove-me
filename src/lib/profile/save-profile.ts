/**
 * Profile save module - encrypts and stores profile data to Supabase.
 * All PII is encrypted client-side before storage.
 */

import { encrypt } from '@/lib/crypto/encryption'
import { deriveKey } from '@/lib/crypto/key-derivation'
import { createClient } from '@/lib/supabase/client'
import type { WizardData, Address, Phone, Email } from '@/types/profile'

interface SaveProfileResult {
  success: boolean
  error?: string
}

/**
 * Derives the encryption key for a user based on their ID and stored salt.
 * The salt is retrieved from the profiles table.
 *
 * @param userId - The user's Supabase auth ID
 * @param salt - Base64-encoded salt from profiles table
 * @returns CryptoKey for encryption
 */
async function getEncryptionKey(userId: string, salt: string): Promise<CryptoKey> {
  // Decode the base64 salt
  const saltBytes = Uint8Array.from(atob(salt), (c) => c.charCodeAt(0))

  // Derive key using user ID as passphrase (consistent across sessions)
  return deriveKey(userId, saltBytes)
}

/**
 * Encrypts profile name fields.
 */
async function encryptNameFields(
  data: WizardData,
  key: CryptoKey
): Promise<{
  first_name: string
  first_name_iv: string
  last_name: string
  last_name_iv: string
  middle_name: string | null
  middle_name_iv: string | null
}> {
  const firstName = await encrypt(data.firstName || '', key)
  const lastName = await encrypt(data.lastName || '', key)

  let middleName = null
  let middleNameIv = null
  if (data.middleName) {
    const encrypted = await encrypt(data.middleName, key)
    middleName = encrypted.ciphertext
    middleNameIv = encrypted.iv
  }

  return {
    first_name: firstName.ciphertext,
    first_name_iv: firstName.iv,
    last_name: lastName.ciphertext,
    last_name_iv: lastName.iv,
    middle_name: middleName,
    middle_name_iv: middleNameIv,
  }
}

/**
 * Encrypts an address object and returns data ready for database insert.
 */
async function encryptAddress(
  address: Address,
  key: CryptoKey,
  profileId: string
): Promise<{
  profile_id: string
  encrypted_data: string
  iv: string
  label: string | null
  is_validated: boolean
}> {
  // Encrypt the full address as JSON
  const addressData = JSON.stringify({
    street1: address.street1,
    street2: address.street2,
    city: address.city,
    state: address.state,
    zip: address.zip,
  })

  const encrypted = await encrypt(addressData, key)

  return {
    profile_id: profileId,
    encrypted_data: encrypted.ciphertext,
    iv: encrypted.iv,
    label: address.label || null,
    is_validated: address.isValidated || false,
  }
}

/**
 * Encrypts a phone object and returns data ready for database insert.
 */
async function encryptPhone(
  phone: Phone,
  key: CryptoKey,
  profileId: string
): Promise<{
  profile_id: string
  encrypted_data: string
  iv: string
  type: string | null
}> {
  // Encrypt the phone number
  const encrypted = await encrypt(phone.number, key)

  return {
    profile_id: profileId,
    encrypted_data: encrypted.ciphertext,
    iv: encrypted.iv,
    type: phone.type || null,
  }
}

/**
 * Encrypts an email object and returns data ready for database insert.
 */
async function encryptEmail(
  email: Email,
  key: CryptoKey,
  profileId: string
): Promise<{
  profile_id: string
  encrypted_data: string
  iv: string
  type: string | null
}> {
  // Encrypt the email address
  const encrypted = await encrypt(email.address, key)

  return {
    profile_id: profileId,
    encrypted_data: encrypted.ciphertext,
    iv: encrypted.iv,
    type: email.type || null,
  }
}

/**
 * Saves the user's profile data to Supabase with encryption.
 *
 * This function:
 * 1. Gets the user's encryption salt from profiles table
 * 2. Derives the encryption key from user ID + salt
 * 3. Encrypts all personal data
 * 4. Inserts into appropriate tables
 * 5. Marks onboarding as complete
 *
 * @param data - Wizard data containing all profile information
 * @returns Result object with success status and optional error
 */
export async function saveProfile(data: WizardData): Promise<SaveProfileResult> {
  const supabase = createClient()

  try {
    // Get current user
    const { data: { user }, error: userError } = await supabase.auth.getUser()
    if (userError || !user) {
      return { success: false, error: 'Not authenticated' }
    }

    // Get user's encryption salt from profiles table
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('encryption_salt')
      .eq('id', user.id)
      .single()

    if (profileError || !profile?.encryption_salt) {
      return { success: false, error: 'Profile not found or missing encryption salt' }
    }

    // Derive encryption key
    const encryptionKey = await getEncryptionKey(user.id, profile.encryption_salt)

    // Encrypt name fields
    const encryptedNames = await encryptNameFields(data, encryptionKey)

    // Update profile with encrypted names and mark onboarding complete
    const { error: updateError } = await supabase
      .from('profiles')
      .update({
        first_name: encryptedNames.first_name,
        first_name_iv: encryptedNames.first_name_iv,
        last_name: encryptedNames.last_name,
        last_name_iv: encryptedNames.last_name_iv,
        middle_name: encryptedNames.middle_name,
        middle_name_iv: encryptedNames.middle_name_iv,
        onboarding_completed: true,
        updated_at: new Date().toISOString(),
      })
      .eq('id', user.id)

    if (updateError) {
      console.error('Profile update error:', updateError)
      return { success: false, error: 'Failed to update profile' }
    }

    // Insert addresses
    if (data.addresses && data.addresses.length > 0) {
      const encryptedAddresses = await Promise.all(
        data.addresses.map((address) => encryptAddress(address, encryptionKey, user.id))
      )

      const { error: addressError } = await supabase
        .from('addresses')
        .insert(encryptedAddresses)

      if (addressError) {
        console.error('Address insert error:', addressError)
        return { success: false, error: 'Failed to save addresses' }
      }
    }

    // Insert phones
    if (data.phones && data.phones.length > 0) {
      const encryptedPhones = await Promise.all(
        data.phones.map((phone) => encryptPhone(phone, encryptionKey, user.id))
      )

      const { error: phoneError } = await supabase
        .from('phones')
        .insert(encryptedPhones)

      if (phoneError) {
        console.error('Phone insert error:', phoneError)
        return { success: false, error: 'Failed to save phone numbers' }
      }
    }

    // Insert emails
    if (data.emails && data.emails.length > 0) {
      const encryptedEmails = await Promise.all(
        data.emails.map((email) => encryptEmail(email, encryptionKey, user.id))
      )

      const { error: emailError } = await supabase
        .from('emails')
        .insert(encryptedEmails)

      if (emailError) {
        console.error('Email insert error:', emailError)
        return { success: false, error: 'Failed to save email addresses' }
      }
    }

    return { success: true }
  } catch (error) {
    console.error('Save profile error:', error)
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error occurred',
    }
  }
}
