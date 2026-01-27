/**
 * Profile update module - encrypts and updates profile data in Supabase.
 * All PII is encrypted client-side before storage.
 */

import { encrypt } from '@/lib/crypto/encryption'
import { deriveKey } from '@/lib/crypto/key-derivation'
import { createClient } from '@/lib/supabase/client'
import type { Address, Phone, Email } from '@/types/profile'

interface UpdateResult {
  success: boolean
  error?: string
}

/**
 * Derives the encryption key for a user based on their ID and stored salt.
 */
async function getEncryptionKey(userId: string, salt: string): Promise<CryptoKey> {
  const saltBytes = Uint8Array.from(atob(salt), (c) => c.charCodeAt(0))
  return deriveKey(userId, saltBytes)
}

/**
 * Updates the user's name fields with encryption.
 */
export async function updateName(data: {
  firstName: string
  lastName: string
  middleName?: string
}): Promise<UpdateResult> {
  const supabase = createClient()

  try {
    // Get current user
    const { data: { user }, error: userError } = await supabase.auth.getUser()
    if (userError || !user) {
      return { success: false, error: 'Not authenticated' }
    }

    // Get encryption salt
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('encryption_salt')
      .eq('id', user.id)
      .single()

    if (profileError || !profile?.encryption_salt) {
      return { success: false, error: 'Profile not found' }
    }

    // Derive encryption key
    const key = await getEncryptionKey(user.id, profile.encryption_salt)

    // Encrypt name fields
    const firstName = await encrypt(data.firstName, key)
    const lastName = await encrypt(data.lastName, key)

    let middleName = null
    let middleNameIv = null
    if (data.middleName) {
      const encrypted = await encrypt(data.middleName, key)
      middleName = encrypted.ciphertext
      middleNameIv = encrypted.iv
    }

    // Update profile
    const { error: updateError } = await supabase
      .from('profiles')
      .update({
        first_name: firstName.ciphertext,
        first_name_iv: firstName.iv,
        last_name: lastName.ciphertext,
        last_name_iv: lastName.iv,
        middle_name: middleName,
        middle_name_iv: middleNameIv,
        updated_at: new Date().toISOString(),
      })
      .eq('id', user.id)

    if (updateError) {
      console.error('Name update error:', updateError)
      return { success: false, error: 'Failed to update name' }
    }

    return { success: true }
  } catch (error) {
    console.error('Update name error:', error)
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    }
  }
}

/**
 * Updates the user's addresses with encryption.
 * Deletes all existing addresses and inserts new ones.
 */
export async function updateAddresses(addresses: Address[]): Promise<UpdateResult> {
  const supabase = createClient()

  try {
    // Get current user
    const { data: { user }, error: userError } = await supabase.auth.getUser()
    if (userError || !user) {
      return { success: false, error: 'Not authenticated' }
    }

    // Get encryption salt
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('encryption_salt')
      .eq('id', user.id)
      .single()

    if (profileError || !profile?.encryption_salt) {
      return { success: false, error: 'Profile not found' }
    }

    // Derive encryption key
    const key = await getEncryptionKey(user.id, profile.encryption_salt)

    // Delete all existing addresses for this user
    const { error: deleteError } = await supabase
      .from('addresses')
      .delete()
      .eq('profile_id', user.id)

    if (deleteError) {
      console.error('Address delete error:', deleteError)
      return { success: false, error: 'Failed to delete existing addresses' }
    }

    // Insert new encrypted addresses
    if (addresses.length > 0) {
      const encryptedAddresses = await Promise.all(
        addresses.map(async (address) => {
          const addressData = JSON.stringify({
            street1: address.street1,
            street2: address.street2,
            city: address.city,
            state: address.state,
            zip: address.zip,
          })
          const encrypted = await encrypt(addressData, key)

          return {
            profile_id: user.id,
            encrypted_data: encrypted.ciphertext,
            iv: encrypted.iv,
            label: address.label || null,
            is_validated: address.isValidated || false,
          }
        })
      )

      const { error: insertError } = await supabase
        .from('addresses')
        .insert(encryptedAddresses)

      if (insertError) {
        console.error('Address insert error:', insertError)
        return { success: false, error: 'Failed to save addresses' }
      }
    }

    return { success: true }
  } catch (error) {
    console.error('Update addresses error:', error)
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    }
  }
}

/**
 * Updates the user's phone numbers with encryption.
 * Deletes all existing phones and inserts new ones.
 */
export async function updatePhones(phones: Phone[]): Promise<UpdateResult> {
  const supabase = createClient()

  try {
    // Get current user
    const { data: { user }, error: userError } = await supabase.auth.getUser()
    if (userError || !user) {
      return { success: false, error: 'Not authenticated' }
    }

    // Get encryption salt
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('encryption_salt')
      .eq('id', user.id)
      .single()

    if (profileError || !profile?.encryption_salt) {
      return { success: false, error: 'Profile not found' }
    }

    // Derive encryption key
    const key = await getEncryptionKey(user.id, profile.encryption_salt)

    // Delete all existing phones for this user
    const { error: deleteError } = await supabase
      .from('phones')
      .delete()
      .eq('profile_id', user.id)

    if (deleteError) {
      console.error('Phone delete error:', deleteError)
      return { success: false, error: 'Failed to delete existing phones' }
    }

    // Insert new encrypted phones
    if (phones.length > 0) {
      const encryptedPhones = await Promise.all(
        phones.map(async (phone) => {
          const encrypted = await encrypt(phone.number, key)

          return {
            profile_id: user.id,
            encrypted_data: encrypted.ciphertext,
            iv: encrypted.iv,
            type: phone.type || null,
          }
        })
      )

      const { error: insertError } = await supabase
        .from('phones')
        .insert(encryptedPhones)

      if (insertError) {
        console.error('Phone insert error:', insertError)
        return { success: false, error: 'Failed to save phone numbers' }
      }
    }

    return { success: true }
  } catch (error) {
    console.error('Update phones error:', error)
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    }
  }
}

/**
 * Updates the user's email addresses with encryption.
 * Deletes all existing emails and inserts new ones.
 */
export async function updateEmails(emails: Email[]): Promise<UpdateResult> {
  const supabase = createClient()

  try {
    // Get current user
    const { data: { user }, error: userError } = await supabase.auth.getUser()
    if (userError || !user) {
      return { success: false, error: 'Not authenticated' }
    }

    // Get encryption salt
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('encryption_salt')
      .eq('id', user.id)
      .single()

    if (profileError || !profile?.encryption_salt) {
      return { success: false, error: 'Profile not found' }
    }

    // Derive encryption key
    const key = await getEncryptionKey(user.id, profile.encryption_salt)

    // Delete all existing emails for this user
    const { error: deleteError } = await supabase
      .from('emails')
      .delete()
      .eq('profile_id', user.id)

    if (deleteError) {
      console.error('Email delete error:', deleteError)
      return { success: false, error: 'Failed to delete existing emails' }
    }

    // Insert new encrypted emails
    if (emails.length > 0) {
      const encryptedEmails = await Promise.all(
        emails.map(async (email) => {
          const encrypted = await encrypt(email.address, key)

          return {
            profile_id: user.id,
            encrypted_data: encrypted.ciphertext,
            iv: encrypted.iv,
            type: email.type || null,
          }
        })
      )

      const { error: insertError } = await supabase
        .from('emails')
        .insert(encryptedEmails)

      if (insertError) {
        console.error('Email insert error:', insertError)
        return { success: false, error: 'Failed to save email addresses' }
      }
    }

    return { success: true }
  } catch (error) {
    console.error('Update emails error:', error)
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    }
  }
}
