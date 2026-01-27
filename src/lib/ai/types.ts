// Application-level AI types

import type { RemovalApproachRow } from '@/types/ai';
import type { RemovalStatus, UserSettingsRow } from '@/types/settings';

// Re-export RemovalStatus for convenience
export type { RemovalStatus } from '@/types/settings';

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
  status: RemovalStatus;
  rejectedAt: string | null;
  skippedAt: string | null;
  createdBy: string;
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
    status: row.status as RemovalStatus,
    rejectedAt: row.rejected_at,
    skippedAt: row.skipped_at,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface UserSettings {
  id: string;
  requireReview: boolean;
  autoApproveThreshold: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * Converts a database row to application-level UserSettings.
 * Transforms snake_case to camelCase.
 */
export function settingsRowToSettings(row: UserSettingsRow): UserSettings {
  return {
    id: row.id,
    requireReview: row.require_review,
    autoApproveThreshold: row.auto_approve_threshold,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
