/**
 * Submit Email Inngest Function
 * Handles email-based removal requests.
 */

import { inngest } from '@/inngest/client';
import { sendRemovalEmail } from '@/lib/submission/email-sender';
import { updateSubmissionStatus, getSubmissionById } from '@/lib/submission/queries';
import { getApproachByBrokerId } from '@/lib/approaches/storage';
import { createClient } from '@/lib/supabase/server';

export const submitEmail = inngest.createFunction(
  {
    id: 'submit-email',
    // Inngest Cloud provides exponential backoff by default for retries
    retries: 3,
    concurrency: {
      limit: 4,
      key: 'event.data.userId',
    },
    throttle: {
      limit: 1,
      period: '10s',
      key: 'event.data.brokerId',
    },
  },
  { event: 'submission/single.requested' },
  async ({ event, step }) => {
    const { userId, submissionId, brokerId, method } = event.data;

    // Only handle email method
    if (method !== 'email') {
      return { skipped: true, reason: 'Not an email submission' };
    }

    // Step 1: Load data
    const data = await step.run('load-data', async () => {
      const [submissionResult, approachResult] = await Promise.all([
        getSubmissionById(submissionId),
        getApproachByBrokerId(brokerId),
      ]);

      if (!submissionResult.submission) {
        throw new Error('Submission not found');
      }
      if (!approachResult.approach) {
        throw new Error('Approach not found');
      }

      const supabase = await createClient();

      // Get broker details
      const { data: broker } = await supabase
        .from('brokers')
        .select('name, email_address')
        .eq('id', brokerId)
        .single();

      if (!broker?.email_address) {
        throw new Error('Broker email not found');
      }

      // Get user profile (decrypted data needed)
      const { data: profile } = await supabase
        .from('profiles')
        .select('first_name, last_name')
        .eq('id', userId)
        .single();

      // Get user's primary email
      const { data: emails } = await supabase
        .from('profile_emails')
        .select('encrypted_data')
        .eq('profile_id', userId)
        .limit(1);

      return {
        submission: submissionResult.submission,
        approach: approachResult.approach,
        broker,
        profile,
        userEmail: emails?.[0] || null,
      };
    });

    // Step 2: Update status to submitting
    await step.run('update-status-submitting', async () => {
      await updateSubmissionStatus(submissionId, 'submitting', {
        attemptCount: data.submission.attempt_count + 1,
      });
    });

    // Step 3: Send email
    const result = await step.run('send-email', async () => {
      // Note: In a full implementation, we'd decrypt profile data here
      // For now, using placeholder - integration with crypto module needed
      const userName = data.profile
        ? `${data.profile.first_name || ''} ${data.profile.last_name || ''}`.trim() || 'User'
        : 'User';

      return sendRemovalEmail({
        brokerEmail: data.broker.email_address!,
        brokerName: data.broker.name,
        userName,
        userEmail: 'user@example.com',  // Would decrypt from profile
      });
    });

    // Step 4: Update final status
    if (result.success) {
      await step.run('update-status-success', async () => {
        await updateSubmissionStatus(submissionId, 'success', {
          submittedAt: new Date(),
        });
      });
      return { success: true, messageId: result.messageId };
    } else {
      await step.run('update-status-failed', async () => {
        await updateSubmissionStatus(submissionId, 'failed', {
          lastError: result.error || 'Unknown error',
        });
      });
      throw new Error(result.error || 'Email send failed');
    }
  }
);
