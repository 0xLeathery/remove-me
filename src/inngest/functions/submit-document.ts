/**
 * Submit Document Inngest Function
 * Handles document upload submissions with Playwright automation.
 *
 * This function:
 * 1. Downloads and decrypts required identity documents
 * 2. Uses Playwright to navigate to the broker's upload page
 * 3. Fills form fields and uploads documents
 * 4. Tracks success/failure for retries
 *
 * Note: Inngest Cloud provides exponential backoff by default for retries.
 * The retry delay increases exponentially between attempts.
 */

import { inngest } from '@/inngest/client';
import { downloadDocumentServer } from '@/lib/documents/server';
import { updateSubmissionStatus, getSubmissionById } from '@/lib/submission/queries';
import { getApproachByBrokerId } from '@/lib/approaches/storage';
import { createAdminClient } from '@/lib/supabase/admin';
import { chromium } from 'playwright';

interface FieldMapping {
  profileField: string;
  selector: string;
  type: 'text' | 'select' | 'checkbox' | 'radio' | 'file';
  /** For file type, the document ID to upload */
  documentId?: string;
}

interface SubmitAction {
  selector: string;
}

interface DownloadedDocument {
  selector: string;
  /** Base64 encoded file content (ArrayBuffer serialization via Inngest) */
  base64Content: string;
  filename: string;
  contentType: string;
}

export const submitDocument = inngest.createFunction(
  {
    id: 'submit-document',
    // Inngest Cloud provides exponential backoff by default for retries
    retries: 3,
    concurrency: {
      limit: 4,          // 3-5 concurrent per decisions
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

    // Only handle document_upload method
    if (method !== 'document_upload') {
      return { skipped: true, reason: 'Not a document upload submission' };
    }

    // Step 1: Load submission, approach, and broker data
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

      const supabase = createAdminClient();

      // Get broker details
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

    // Step 3: Download and decrypt required documents
    const documents = await step.run('download-documents', async () => {
      const approach = data.approach;

      // Extract file upload fields from field_mappings
      // For document_upload approaches, file fields contain documentId
      const fieldMappings = (approach.field_mappings as FieldMapping[]) || [];
      const fileFields = fieldMappings.filter(
        (m) => m.type === 'file' && m.documentId
      );

      if (fileFields.length === 0) {
        throw new Error('No document uploads configured in approach field_mappings');
      }

      const downloadResults: DownloadedDocument[] = await Promise.all(
        fileFields.map(async (field) => {
          const result = await downloadDocumentServer(field.documentId!, userId);

          if ('error' in result) {
            throw new Error(`Failed to download document ${field.documentId}: ${result.error}`);
          }

          // Convert ArrayBuffer to base64 for serialization through Inngest steps
          const base64Content = Buffer.from(result.buffer).toString('base64');

          return {
            selector: field.selector,
            base64Content,
            filename: result.filename,
            contentType: result.contentType,
          };
        })
      );

      return downloadResults;
    });

    // Step 4: Upload documents to broker using Playwright
    const result = await step.run('upload-to-broker', async () => {
      const approach = data.approach;
      const uploadUrl = data.broker.opt_out_url || `https://${data.broker.domain}`;

      const browser = await chromium.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox'],
      });

      try {
        const context = await browser.newContext({
          userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        });
        const page = await context.newPage();

        // Navigate to upload page
        await page.goto(uploadUrl, { waitUntil: 'networkidle' });

        // Fill any non-file fields first
        const fieldMappings = (approach.field_mappings as FieldMapping[]) || [];
        for (const mapping of fieldMappings) {
          if (mapping.type === 'file') continue; // Handle separately

          const locator = page.locator(mapping.selector);
          await locator.waitFor({ state: 'visible', timeout: 10000 });

          if (mapping.type === 'text') {
            await locator.fill(getProfileValue(data.profile, mapping.profileField));
          } else if (mapping.type === 'checkbox') {
            const value = getProfileValue(data.profile, mapping.profileField);
            if (value === 'true' || value === '1') {
              await locator.check();
            }
          } else if (mapping.type === 'select') {
            await locator.selectOption(getProfileValue(data.profile, mapping.profileField));
          }

          // Human-like delay between fields
          await page.waitForTimeout(100 + Math.random() * 300);
        }

        // Upload documents using setInputFiles with buffer
        for (const doc of documents) {
          const fileInput = page.locator(doc.selector);
          await fileInput.waitFor({ state: 'attached', timeout: 10000 });

          // Convert base64 back to Buffer for Playwright's setInputFiles
          const fileBuffer = Buffer.from(doc.base64Content, 'base64');

          await fileInput.setInputFiles({
            name: doc.filename,
            mimeType: doc.contentType,
            buffer: fileBuffer,
          });

          // Wait for upload to complete (if broker shows progress)
          await page.waitForTimeout(1000 + Math.random() * 2000);
        }

        // Click submit button
        const submitAction = approach.submit_action as SubmitAction | undefined;
        if (submitAction?.selector) {
          await Promise.all([
            page.waitForURL('**/*', { timeout: 60000 }).catch(() => {
              // Some forms don't navigate, just show success message
            }),
            page.locator(submitAction.selector).click(),
          ]);

          // Wait for response
          await page.waitForTimeout(2000);
        }

        // Check for success indicators
        const currentUrl = page.url();
        const pageContent = await page.content();

        // Common success indicators
        const successIndicators = [
          'success',
          'thank you',
          'received',
          'submitted',
          'confirmation',
        ];

        const hasSuccessIndicator = successIndicators.some(
          (indicator) =>
            currentUrl.toLowerCase().includes(indicator) ||
            pageContent.toLowerCase().includes(indicator)
        );

        return {
          success: hasSuccessIndicator,
          finalUrl: currentUrl,
          error: hasSuccessIndicator ? undefined : 'No success indicator found on page',
        };
      } finally {
        await browser.close();
      }
    });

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
          lastError: result.error || 'Unknown error during document upload',
        });
      });
      throw new Error(result.error || 'Document upload submission failed');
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
