-- Profiles table (linked to auth.users)
CREATE TABLE profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  first_name TEXT,  -- Encrypted
  last_name TEXT,   -- Encrypted
  middle_name TEXT, -- Encrypted (optional)
  encryption_salt TEXT NOT NULL,  -- Base64 encoded salt for key derivation
  onboarding_completed BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Addresses table (up to 5 per user)
CREATE TABLE addresses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
  encrypted_data TEXT NOT NULL,  -- JSON encrypted: {street1, street2, city, state, zip}
  iv TEXT NOT NULL,              -- Initialization vector for decryption
  label TEXT,                    -- 'home', 'work', 'previous' etc (not sensitive)
  is_validated BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Phones table (up to 3 per user)
CREATE TABLE phones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
  encrypted_data TEXT NOT NULL,  -- Encrypted phone number
  iv TEXT NOT NULL,
  type TEXT,                     -- 'mobile', 'home', 'work' (not sensitive)
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Emails table (up to 3 per user, separate from auth email)
CREATE TABLE emails (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
  encrypted_data TEXT NOT NULL,  -- Encrypted email address
  iv TEXT NOT NULL,
  type TEXT,                     -- 'personal', 'work', 'old' (not sensitive)
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Documents table (identity documents for broker verification)
CREATE TABLE documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL,    -- Path in Supabase Storage (encrypted file)
  file_type TEXT NOT NULL,       -- 'drivers_license', 'passport', 'utility_bill'
  original_filename TEXT,        -- Encrypted original filename
  iv TEXT NOT NULL,
  uploaded_at TIMESTAMPTZ DEFAULT NOW()
);

-- Enable RLS
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE phones ENABLE ROW LEVEL SECURITY;
ALTER TABLE emails ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents ENABLE ROW LEVEL SECURITY;

-- RLS Policies: Users can only access their own data
CREATE POLICY "Users can view own profile"
  ON profiles FOR SELECT
  USING (auth.uid() = id);

CREATE POLICY "Users can update own profile"
  ON profiles FOR UPDATE
  USING (auth.uid() = id);

CREATE POLICY "Users can insert own profile"
  ON profiles FOR INSERT
  WITH CHECK (auth.uid() = id);

-- Address policies
CREATE POLICY "Users can view own addresses"
  ON addresses FOR SELECT
  USING (profile_id = auth.uid());

CREATE POLICY "Users can insert own addresses"
  ON addresses FOR INSERT
  WITH CHECK (profile_id = auth.uid());

CREATE POLICY "Users can update own addresses"
  ON addresses FOR UPDATE
  USING (profile_id = auth.uid());

CREATE POLICY "Users can delete own addresses"
  ON addresses FOR DELETE
  USING (profile_id = auth.uid());

-- Phone policies (same pattern)
CREATE POLICY "Users can view own phones"
  ON phones FOR SELECT
  USING (profile_id = auth.uid());

CREATE POLICY "Users can insert own phones"
  ON phones FOR INSERT
  WITH CHECK (profile_id = auth.uid());

CREATE POLICY "Users can update own phones"
  ON phones FOR UPDATE
  USING (profile_id = auth.uid());

CREATE POLICY "Users can delete own phones"
  ON phones FOR DELETE
  USING (profile_id = auth.uid());

-- Email policies (same pattern)
CREATE POLICY "Users can view own emails"
  ON emails FOR SELECT
  USING (profile_id = auth.uid());

CREATE POLICY "Users can insert own emails"
  ON emails FOR INSERT
  WITH CHECK (profile_id = auth.uid());

CREATE POLICY "Users can update own emails"
  ON emails FOR UPDATE
  USING (profile_id = auth.uid());

CREATE POLICY "Users can delete own emails"
  ON emails FOR DELETE
  USING (profile_id = auth.uid());

-- Document policies (same pattern)
CREATE POLICY "Users can view own documents"
  ON documents FOR SELECT
  USING (profile_id = auth.uid());

CREATE POLICY "Users can insert own documents"
  ON documents FOR INSERT
  WITH CHECK (profile_id = auth.uid());

CREATE POLICY "Users can delete own documents"
  ON documents FOR DELETE
  USING (profile_id = auth.uid());

-- Trigger to auto-create profile on signup
CREATE OR REPLACE FUNCTION handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO profiles (id, encryption_salt)
  VALUES (NEW.id, encode(gen_random_bytes(16), 'base64'));
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION handle_new_user();

-- Function to check address count limit
CREATE OR REPLACE FUNCTION check_address_limit()
RETURNS TRIGGER AS $$
BEGIN
  IF (SELECT COUNT(*) FROM addresses WHERE profile_id = NEW.profile_id) >= 5 THEN
    RAISE EXCEPTION 'Maximum 5 addresses allowed per user';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER enforce_address_limit
  BEFORE INSERT ON addresses
  FOR EACH ROW EXECUTE FUNCTION check_address_limit();

-- Function to check phone count limit
CREATE OR REPLACE FUNCTION check_phone_limit()
RETURNS TRIGGER AS $$
BEGIN
  IF (SELECT COUNT(*) FROM phones WHERE profile_id = NEW.profile_id) >= 3 THEN
    RAISE EXCEPTION 'Maximum 3 phone numbers allowed per user';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER enforce_phone_limit
  BEFORE INSERT ON phones
  FOR EACH ROW EXECUTE FUNCTION check_phone_limit();

-- Function to check email count limit
CREATE OR REPLACE FUNCTION check_email_limit()
RETURNS TRIGGER AS $$
BEGIN
  IF (SELECT COUNT(*) FROM emails WHERE profile_id = NEW.profile_id) >= 3 THEN
    RAISE EXCEPTION 'Maximum 3 email addresses allowed per user';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER enforce_email_limit
  BEFORE INSERT ON emails
  FOR EACH ROW EXECUTE FUNCTION check_email_limit();

-- Updated_at trigger function
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER profiles_updated_at
  BEFORE UPDATE ON profiles
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER addresses_updated_at
  BEFORE UPDATE ON addresses
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER phones_updated_at
  BEFORE UPDATE ON phones
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE TRIGGER emails_updated_at
  BEFORE UPDATE ON emails
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
