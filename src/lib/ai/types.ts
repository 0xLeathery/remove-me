// Application-level AI types

import type { AiSettingsRow, RemovalApproachRow } from '@/types/ai';

export type AiProvider = 'anthropic' | 'openai' | 'google' | 'ollama';
export type RemovalMethod = 'web_form' | 'email' | 'document_upload' | 'phone' | 'mail';
export type ProfileField = 'firstName' | 'lastName' | 'email' | 'phone' | 'address' | 'city' | 'state' | 'zip' | 'dateOfBirth' | 'other';

export interface FieldMapping {
  htmlId: string;
  htmlName: string;
  label: string;
  inputType: string;
  required: boolean;
  profileField?: ProfileField;
}

export interface SubmitAction {
  type: 'button_click' | 'form_submit' | 'email_send';
  selector?: string;
  emailAddress?: string;
}

export interface RemovalApproach {
  id: string;
  brokerId: string;
  removalMethod: RemovalMethod;
  fieldMappings: FieldMapping[];
  submitAction: SubmitAction;
  confidence: number;
  notes: string | null;
  formHash: string | null;
  isApproved: boolean;
  approvedBy: string | null;
  approvedAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface AiSettings {
  id: string;
  userId: string;
  provider: AiProvider;
  ollamaBaseUrl: string | null;
  modelOverride: string | null;
  hasApiKey: boolean; // Don't expose actual key to client
  createdAt: string;
  updatedAt: string;
}

/**
 * Converts a database row to application-level RemovalApproach.
 * Transforms snake_case to camelCase and parses JSONB fields.
 */
export function approachRowToApproach(row: RemovalApproachRow): RemovalApproach {
  return {
    id: row.id,
    brokerId: row.broker_id,
    removalMethod: row.removal_method as RemovalMethod,
    fieldMappings: (row.field_mappings as FieldMapping[]) || [],
    submitAction: row.submit_action as SubmitAction,
    confidence: row.confidence,
    notes: row.notes,
    formHash: row.form_hash,
    isApproved: row.is_approved,
    approvedBy: row.approved_by,
    approvedAt: row.approved_at,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Converts a database row to application-level AiSettings.
 * Transforms snake_case to camelCase and hides encrypted key.
 */
export function settingsRowToSettings(row: AiSettingsRow): AiSettings {
  return {
    id: row.id,
    userId: row.user_id,
    provider: row.provider as AiProvider,
    ollamaBaseUrl: row.ollama_base_url,
    modelOverride: row.model_override,
    hasApiKey: row.encrypted_api_key !== null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
