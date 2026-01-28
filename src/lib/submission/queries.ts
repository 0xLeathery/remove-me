/**
 * Submission Database Queries
 * CRUD operations for tracking submission state.
 */

import { createClient } from '@/lib/supabase/server';
import type { SubmissionRow, SubmissionStatus } from '@/types/submission';

export interface CreateSubmissionParams {
  approachId: string;
  userId: string;
  maxAttempts?: number;
}

export async function createSubmission(params: CreateSubmissionParams): Promise<{
  submission: SubmissionRow | null;
  error?: string;
}> {
  const { approachId, userId, maxAttempts = 3 } = params;
  const supabase = await createClient();

  const { data, error } = await supabase
    .from('submissions')
    .insert({
      approach_id: approachId,
      user_id: userId,
      max_attempts: maxAttempts,
      status: 'pending',
    })
    .select()
    .single();

  if (error) {
    // Handle unique constraint violation (submission already exists)
    if (error.code === '23505') {
      return { submission: null, error: 'Submission already exists for this approach' };
    }
    return { submission: null, error: error.message };
  }

  return { submission: data };
}

export async function updateSubmissionStatus(
  submissionId: string,
  status: SubmissionStatus,
  additionalFields?: {
    lastError?: string;
    attemptCount?: number;
    submittedAt?: Date;
    nextRetryAt?: Date;
  }
): Promise<{ success: boolean; error?: string }> {
  const supabase = await createClient();

  const updateData: Record<string, unknown> = { status };

  if (additionalFields?.lastError !== undefined) {
    updateData.last_error = additionalFields.lastError;
  }
  if (additionalFields?.attemptCount !== undefined) {
    updateData.attempt_count = additionalFields.attemptCount;
  }
  if (additionalFields?.submittedAt) {
    updateData.submitted_at = additionalFields.submittedAt.toISOString();
  }
  if (additionalFields?.nextRetryAt) {
    updateData.next_retry_at = additionalFields.nextRetryAt.toISOString();
  }

  const { error } = await supabase
    .from('submissions')
    .update(updateData)
    .eq('id', submissionId);

  if (error) {
    return { success: false, error: error.message };
  }

  return { success: true };
}

export async function getSubmissionsByUser(userId: string): Promise<{
  submissions: SubmissionRow[];
  error?: string;
}> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from('submissions')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) {
    return { submissions: [], error: error.message };
  }

  return { submissions: data || [] };
}

export async function getSubmissionById(submissionId: string): Promise<{
  submission: SubmissionRow | null;
  error?: string;
}> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from('submissions')
    .select('*')
    .eq('id', submissionId)
    .single();

  if (error && error.code !== 'PGRST116') {
    return { submission: null, error: error.message };
  }

  return { submission: data };
}

export async function getPendingSubmissions(userId: string): Promise<{
  submissions: SubmissionRow[];
  error?: string;
}> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from('submissions')
    .select('*')
    .eq('user_id', userId)
    .in('status', ['pending', 'submitting'])
    .order('created_at', { ascending: true });

  if (error) {
    return { submissions: [], error: error.message };
  }

  return { submissions: data || [] };
}

export async function cancelSubmission(submissionId: string): Promise<{
  success: boolean;
  error?: string;
}> {
  return updateSubmissionStatus(submissionId, 'cancelled');
}
