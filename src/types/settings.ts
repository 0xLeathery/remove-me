// Database row types for user settings

export type RemovalStatus = 'pending_review' | 'approved' | 'rejected' | 'skipped';

export interface UserSettingsRow {
  id: string;
  require_review: boolean;
  auto_approve_threshold: number;
  created_at: string;
  updated_at: string;
}
