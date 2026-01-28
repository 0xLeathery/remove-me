/**
 * Progress Update Utilities
 * Updates submission status in database for Supabase Realtime.
 */

import { createClient } from '@/lib/supabase/server';
import type { SubmissionStatus } from '@/types/submission';

export interface ProgressMessage {
  submissionId: string;
  status: SubmissionStatus;
  message?: string;
  timestamp: Date;
}

/**
 * Updates submission progress in database.
 * This update triggers Supabase Realtime subscriptions on the client.
 */
export async function updateSubmissionProgress(
  submissionId: string,
  status: SubmissionStatus,
  message?: string
): Promise<{ success: boolean; error?: string }> {
  const supabase = await createClient();

  const { error } = await supabase
    .from('submissions')
    .update({
      status,
      updated_at: new Date().toISOString(),
    })
    .eq('id', submissionId);

  if (error) {
    return { success: false, error: error.message };
  }

  return { success: true };
}

/**
 * Batch update progress for multiple submissions.
 */
export async function batchUpdateProgress(
  updates: Array<{ submissionId: string; status: SubmissionStatus }>
): Promise<{ success: boolean; error?: string }> {
  const supabase = await createClient();

  // Supabase doesn't support batch updates with different values per row
  // So we do individual updates (which will trigger multiple realtime events)
  const results = await Promise.all(
    updates.map(({ submissionId, status }) =>
      supabase
        .from('submissions')
        .update({ status, updated_at: new Date().toISOString() })
        .eq('id', submissionId)
    )
  );

  const errors = results.filter(r => r.error);
  if (errors.length > 0) {
    return {
      success: false,
      error: `${errors.length} updates failed`,
    };
  }

  return { success: true };
}
