/**
 * Submit Web Form Inngest Function
 * Handles web form submissions with CAPTCHA solving and retry logic.
 */

import { inngest } from '@/inngest/client';
import { fillAndSubmitForm, type FormField } from '@/lib/submission/form-filler';
import { solveCaptcha, injectCaptchaToken } from '@/lib/submission/captcha-solver';
import { updateSubmissionStatus, getSubmissionById } from '@/lib/submission/queries';
import { getApproachByBrokerId } from '@/lib/approaches/storage';
import { createClient } from '@/lib/supabase/server';
import { chromium } from 'playwright';

export const submitWebForm = inngest.createFunction(
  {
    id: 'submit-web-form',
    // Inngest Cloud provides exponential backoff by default for retries
    retries: 3,
    concurrency: {
      limit: 4,  // 3-5 concurrent per decisions
      key: 'event.data.userId',
    },
    throttle: {
      limit: 1,
      period: '10s',
      key: 'event.data.brokerId',  // Per-broker rate limit
    },
  },
  { event: 'submission/single.requested' },
  async ({ event, step }) => {
    const { userId, submissionId, brokerId, method } = event.data;

    // Only handle web_form method
    if (method !== 'web_form') {
      return { skipped: true, reason: 'Not a web form submission' };
    }

    // Step 1: Load submission and approach data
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

      // Get broker details
      const supabase = await createClient();
      const { data: broker } = await supabase
        .from('brokers')
        .select('name, domain, opt_out_url')
        .eq('id', brokerId)
        .single();

      if (!broker) {
        throw new Error('Broker not found');
      }

      // Get user profile for form data
      const { data: profile } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .single();

      return {
        submission: submissionResult.submission,
        approach: approachResult.approach,
        broker,
        profile,
      };
    });

    // Step 2: Update status to submitting
    await step.run('update-status-submitting', async () => {
      await updateSubmissionStatus(submissionId, 'submitting', {
        attemptCount: data.submission.attempt_count + 1,
      });
    });

    // Step 3: Attempt form submission
    const result = await step.run('submit-form', async () => {
      const approach = data.approach;
      const formUrl = data.broker.opt_out_url || `https://${data.broker.domain}`;

      // Map approach fields to form fields
      // field_mappings is JSONB with structure: [{ profileField: string, selector: string, type: string }]
      const fieldMappings = approach.field_mappings as Array<{
        profileField: string;
        selector: string;
        type: 'text' | 'select' | 'checkbox' | 'radio' | 'file';
      }>;

      const fields: FormField[] = fieldMappings.map(mapping => ({
        selector: mapping.selector,
        value: getProfileValue(data.profile, mapping.profileField),
        type: mapping.type,
      }));

      // Get submit action
      const submitAction = approach.submit_action as { selector: string };

      return fillAndSubmitForm({
        url: formUrl,
        fields,
        submitSelector: submitAction.selector,
        timeout: 60000,  // 1 minute timeout
      });
    });

    // Step 4: Handle CAPTCHA if detected
    if (result.hasCaptcha && result.captchaData) {
      const captchaResult = await step.run('solve-captcha', async () => {
        const solution = await solveCaptcha(
          result.captchaData!,
          result.finalUrl
        );

        // Re-attempt with CAPTCHA solution
        const browser = await chromium.launch({
          headless: true,
          args: ['--no-sandbox', '--disable-setuid-sandbox'],
        });

        try {
          const context = await browser.newContext({
            userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          });
          const page = await context.newPage();
          await page.goto(result.finalUrl, { waitUntil: 'networkidle' });

          // Inject CAPTCHA solution
          await injectCaptchaToken(page, solution);

          // Re-fill form and submit
          const approach = data.approach;
          const fieldMappings = approach.field_mappings as Array<{
            profileField: string;
            selector: string;
            type: 'text' | 'select' | 'checkbox' | 'radio' | 'file';
          }>;

          for (const mapping of fieldMappings) {
            const locator = page.locator(mapping.selector);
            await locator.waitFor({ state: 'visible', timeout: 5000 });
            await locator.fill(getProfileValue(data.profile, mapping.profileField));
            await page.waitForTimeout(100 + Math.random() * 300);
          }

          const submitAction = approach.submit_action as { selector: string };
          await Promise.all([
            page.waitForURL('**/*', { timeout: 60000 }),
            page.locator(submitAction.selector).click(),
          ]);

          return {
            success: true,
            finalUrl: page.url(),
          };
        } finally {
          await browser.close();
        }
      });

      if (captchaResult.success) {
        await step.run('update-status-success', async () => {
          await updateSubmissionStatus(submissionId, 'success', {
            submittedAt: new Date(),
          });
        });
        return { success: true, finalUrl: captchaResult.finalUrl };
      }
    }

    // Step 5: Update final status
    if (result.success) {
      await step.run('update-status-success', async () => {
        await updateSubmissionStatus(submissionId, 'success', {
          submittedAt: new Date(),
        });
      });
      return { success: true, finalUrl: result.finalUrl };
    } else {
      await step.run('update-status-failed', async () => {
        await updateSubmissionStatus(submissionId, 'failed', {
          lastError: result.error || 'Unknown error',
        });
      });
      throw new Error(result.error || 'Form submission failed');
    }
  }
);

// Helper to extract profile values by field name
function getProfileValue(profile: Record<string, unknown> | null, fieldName: string): string {
  if (!profile) return '';

  // Handle nested fields like "addresses[0].city"
  const parts = fieldName.split('.');
  let value: unknown = profile;

  for (const part of parts) {
    if (value === null || value === undefined) return '';

    // Handle array notation like "addresses[0]"
    const arrayMatch = part.match(/^(\w+)\[(\d+)\]$/);
    if (arrayMatch) {
      const [, arrayName, index] = arrayMatch;
      value = (value as Record<string, unknown[]>)[arrayName]?.[parseInt(index)];
    } else {
      value = (value as Record<string, unknown>)[part];
    }
  }

  return String(value ?? '');
}
