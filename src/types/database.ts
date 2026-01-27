// Database row types (encrypted data as stored)

export interface ProfileRow {
  id: string
  first_name: string | null
  first_name_iv: string | null
  last_name: string | null
  last_name_iv: string | null
  middle_name: string | null
  middle_name_iv: string | null
  encryption_salt: string
  onboarding_completed: boolean
  created_at: string
  updated_at: string
}

export interface AddressRow {
  id: string
  profile_id: string
  encrypted_data: string
  iv: string
  label: string | null
  is_validated: boolean
  created_at: string
  updated_at: string
}

export interface PhoneRow {
  id: string
  profile_id: string
  encrypted_data: string
  iv: string
  type: string | null
  created_at: string
  updated_at: string
}

export interface EmailRow {
  id: string
  profile_id: string
  encrypted_data: string
  iv: string
  type: string | null
  created_at: string
  updated_at: string
}

export interface DocumentRow {
  id: string
  profile_id: string
  storage_path: string
  file_type: string
  original_filename: string | null
  iv: string
  uploaded_at: string
}
