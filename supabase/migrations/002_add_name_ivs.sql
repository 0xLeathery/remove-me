-- Add IV columns for encrypted name fields in profiles table
-- This migration adds the initialization vectors needed for AES-GCM decryption

ALTER TABLE profiles
  ADD COLUMN first_name_iv TEXT,
  ADD COLUMN last_name_iv TEXT,
  ADD COLUMN middle_name_iv TEXT;

-- Comment on new columns
COMMENT ON COLUMN profiles.first_name_iv IS 'Initialization vector for first_name encryption';
COMMENT ON COLUMN profiles.last_name_iv IS 'Initialization vector for last_name encryption';
COMMENT ON COLUMN profiles.middle_name_iv IS 'Initialization vector for middle_name encryption';
