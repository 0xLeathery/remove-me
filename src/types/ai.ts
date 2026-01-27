// Database row types for AI tables

export type AiProviderType = 'anthropic' | 'openai' | 'google' | 'ollama';
export type RemovalMethodType = 'web_form' | 'email' | 'document_upload' | 'phone' | 'mail';

export interface AiSettingsRow {
  id: string;
  user_id: string;
  provider: AiProviderType;
  encrypted_api_key: string | null;
  api_key_iv: string | null;
  ollama_base_url: string | null;
  model_override: string | null;
  created_at: string;
  updated_at: string;
}

export interface RemovalApproachRow {
  id: string;
  broker_id: string;
  removal_method: RemovalMethodType;
  field_mappings: unknown; // JSONB
  submit_action: unknown;  // JSONB
  confidence: number;
  notes: string | null;
  form_hash: string | null;
  is_approved: boolean;
  approved_by: string | null;
  approved_at: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface ApproachVersionRow {
  id: string;
  approach_id: string;
  version_number: number;
  field_mappings: unknown;
  submit_action: unknown;
  confidence: number;
  notes: string | null;
  form_hash: string | null;
  created_at: string;
}
