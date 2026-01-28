// Database row types for submissions table
// Matches database schema exactly

export type SubmissionStatus = 'pending' | 'submitting' | 'success' | 'failed' | 'cancelled';

export interface SubmissionRow {
  id: string;
  approach_id: string;
  user_id: string;
  status: SubmissionStatus;
  attempt_count: number;
  max_attempts: number;
  last_error: string | null;
  submitted_at: string | null;
  next_retry_at: string | null;
  created_at: string;
  updated_at: string;
}
