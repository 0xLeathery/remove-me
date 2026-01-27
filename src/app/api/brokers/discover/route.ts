/**
 * Broker discovery API route
 *
 * POST /api/brokers/discover
 *
 * Uses the authenticated user's profile data (decrypted server-side)
 * to search for data brokers that may have their information.
 */

import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { discoverBrokers, type DiscoveryInput } from '@/lib/brokers/search'
import { decrypt } from '@/lib/crypto/encryption'
import { deriveKey } from '@/lib/crypto/key-derivation'
import type { ProfileRow, AddressRow } from '@/types/database'

/**
 * Derives the encryption key for a user based on their ID and stored salt.
 */
async function getEncryptionKey(userId: string, salt: string): Promise<CryptoKey> {
  // Decode the base64 salt
  const saltBytes = Uint8Array.from(atob(salt), (c) => c.charCodeAt(0))
  // Derive key using user ID as passphrase (consistent across sessions)
  return deriveKey(userId, saltBytes)
}

export async function POST() {
  try {
    const supabase = await createClient()

    // Get authenticated user
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser()

    if (userError || !user) {
      return NextResponse.json(
        { error: 'Not authenticated' },
        { status: 401 }
      )
    }

    // Fetch user's profile with encryption salt
    const { data: profileRow, error: profileError } = await supabase
      .from('profiles')
      .select('first_name, first_name_iv, last_name, last_name_iv, encryption_salt')
      .eq('id', user.id)
      .single()

    if (profileError || !profileRow) {
      return NextResponse.json(
        { error: 'Profile not found' },
        { status: 400 }
      )
    }

    const typedProfileRow = profileRow as Pick<
      ProfileRow,
      'first_name' | 'first_name_iv' | 'last_name' | 'last_name_iv' | 'encryption_salt'
    >

    if (!typedProfileRow.encryption_salt) {
      return NextResponse.json(
        { error: 'Profile missing encryption salt' },
        { status: 500 }
      )
    }

    // Derive encryption key
    let encryptionKey: CryptoKey
    try {
      encryptionKey = await getEncryptionKey(user.id, typedProfileRow.encryption_salt)
    } catch (e) {
      console.error('Key derivation error:', e)
      return NextResponse.json(
        { error: 'Failed to derive encryption key' },
        { status: 500 }
      )
    }

    // Decrypt first name and last name
    let firstName = ''
    let lastName = ''
    try {
      if (typedProfileRow.first_name && typedProfileRow.first_name_iv) {
        firstName = await decrypt(
          { ciphertext: typedProfileRow.first_name, iv: typedProfileRow.first_name_iv },
          encryptionKey
        )
      }
      if (typedProfileRow.last_name && typedProfileRow.last_name_iv) {
        lastName = await decrypt(
          { ciphertext: typedProfileRow.last_name, iv: typedProfileRow.last_name_iv },
          encryptionKey
        )
      }
    } catch (e) {
      console.error('Name decryption error:', e)
      return NextResponse.json(
        { error: 'Failed to decrypt profile data' },
        { status: 500 }
      )
    }

    if (!firstName || !lastName) {
      return NextResponse.json(
        { error: 'Profile name data is incomplete' },
        { status: 400 }
      )
    }

    // Fetch user's first address for city/state (optional)
    let city: string | undefined
    let state: string | undefined

    const { data: addressRows } = await supabase
      .from('addresses')
      .select('encrypted_data, iv')
      .eq('profile_id', user.id)
      .order('created_at', { ascending: true })
      .limit(1)

    if (addressRows && addressRows.length > 0) {
      const addressRow = addressRows[0] as Pick<AddressRow, 'encrypted_data' | 'iv'>
      try {
        const decrypted = await decrypt(
          { ciphertext: addressRow.encrypted_data, iv: addressRow.iv },
          encryptionKey
        )
        const addressData = JSON.parse(decrypted)
        city = addressData.city
        state = addressData.state
      } catch (e) {
        // Address decryption is optional, continue without it
        console.warn('Address decryption failed (optional):', e)
      }
    }

    // Fetch existing broker domains to exclude from discovery
    const { data: existingBrokers } = await supabase
      .from('brokers')
      .select('domain')

    const existingDomains = new Set<string>(
      existingBrokers?.map((b: { domain: string }) => b.domain) ?? []
    )

    // Build discovery input
    const discoveryInput: DiscoveryInput = {
      firstName,
      lastName,
      city,
      state,
    }

    // Call discoverBrokers
    const discoveredBrokers = await discoverBrokers(discoveryInput, existingDomains)

    return NextResponse.json({ brokers: discoveredBrokers })
  } catch (error) {
    console.error('Broker discovery error:', error)
    return NextResponse.json(
      { error: 'Discovery failed. Please try again.' },
      { status: 500 }
    )
  }
}
