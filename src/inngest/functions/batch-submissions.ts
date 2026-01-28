/**
 * Batch Submissions Inngest Function
 * Orchestrates multiple submission requests in parallel.
 */

import { inngest } from '@/inngest/client';
import { createSubmission } from '@/lib/submission/queries';
import { createClient } from '@/lib/supabase/server';
import type { RemovalMethodType } from '@/types/ai';

export const batchSubmissions = inngest.createFunction(
  {
    id: 'batch-submissions',
    concurrency: {
      limit: 1,  // Only one batch per user at a time
      key: 'event.data.userId',
    },
  },
  { event: 'submission/batch.started' },
  async ({ event, step }) => {
    const { userId, approachIds } = event.data;

    // Step 1: Create submission records for each approach
    const submissions = await step.run('create-submissions', async () => {
      const supabase = await createClient();

      // Get approach details for each ID
      const { data: approaches, error } = await supabase
        .from('removal_approaches')
        .select('id, broker_id, removal_method')
        .in('id', approachIds)
        .eq('status', 'approved');

      if (error || !approaches) {
        throw new Error('Failed to fetch approaches');
      }

      // Create submission records
      const created: Array<{
        submissionId: string;
        approachId: string;
        brokerId: string;
        method: RemovalMethodType;
      }> = [];

      for (const approach of approaches) {
        const result = await createSubmission({
          approachId: approach.id,
          userId,
        });

        if (result.submission) {
          created.push({
            submissionId: result.submission.id,
            approachId: approach.id,
            brokerId: approach.broker_id,
            method: approach.removal_method as RemovalMethodType,
          });
        }
      }

      return created;
    });

    if (submissions.length === 0) {
      return { success: false, reason: 'No submissions created' };
    }

    // Step 2: Fan out to individual submission functions
    await step.run('dispatch-submissions', async () => {
      // Send events for each submission (Inngest handles parallel execution)
      const events = submissions.map(sub => ({
        name: 'submission/single.requested' as const,
        data: {
          userId,
          submissionId: sub.submissionId,
          approachId: sub.approachId,
          brokerId: sub.brokerId,
          method: sub.method,
        },
      }));

      // Send events to trigger individual submission functions
      for (const event of events) {
        await inngest.send(event);
      }
    });

    return {
      success: true,
      submissionCount: submissions.length,
      submissionIds: submissions.map(s => s.submissionId),
    };
  }
);
