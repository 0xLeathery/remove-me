/**
 * Page Analysis Orchestrator
 * Coordinates page capture, form extraction, and LLM analysis.
 */

import { generateObject } from 'ai';
import { capturePage } from '@/lib/scraping/page-capture';
import { extractFormContext } from '@/lib/scraping/html-parser';
import { computeFormHash } from '@/lib/scraping/form-hash';
import { getModel, getConfiguredProvider, checkProviderConfig } from './providers';
import { RemovalApproachSchema, type AnalysisResult, type RemovalApproach } from './schemas';
import { buildAnalysisPrompt, SYSTEM_PROMPT } from './prompts';
import type { Broker } from '@/lib/brokers/types';
import type { AiProvider } from './types';

export interface AnalyzePageOptions {
  /** The URL of the opt-out page to analyze */
  url: string;
  /** Optional broker context for better analysis */
  broker?: Broker;
  /** Optional provider override (defaults to AI_PROVIDER env var) */
  provider?: AiProvider;
  /** Timeout for page capture in ms (default 30000) */
  timeout?: number;
}

export type AnalyzePageResult =
  | {
      success: true;
      result: AnalysisResult;
    }
  | {
      success: false;
      error: string;
      code: 'CAPTURE_FAILED' | 'ANALYSIS_FAILED' | 'PROVIDER_ERROR' | 'NO_FORM_FOUND' | 'NOT_CONFIGURED';
    };

/**
 * Analyzes a broker opt-out page using AI.
 *
 * Process:
 * 1. Verify AI provider is configured
 * 2. Capture page HTML with Playwright
 * 3. Extract form context with Cheerio
 * 4. Fall back to screenshot if no forms found
 * 5. Send to LLM with structured output
 * 6. Return typed analysis result
 */
export async function analyzeBrokerPage(
  options: AnalyzePageOptions
): Promise<AnalyzePageResult> {
  const {
    url,
    broker,
    provider,
    timeout = 30000,
  } = options;

  // Step 1: Check provider configuration
  const configCheck = checkProviderConfig();
  if (!configCheck.configured) {
    return {
      success: false,
      error: configCheck.error || 'AI provider not configured',
      code: 'NOT_CONFIGURED',
    };
  }

  // Step 2: Capture page
  let captureResult;
  try {
    captureResult = await capturePage(url, {
      timeout,
      waitUntil: 'networkidle',
      includeScreenshot: false, // Will capture later if needed
    });
  } catch (error) {
    return {
      success: false,
      error: `Failed to capture page: ${error instanceof Error ? error.message : 'Unknown error'}`,
      code: 'CAPTURE_FAILED',
    };
  }

  // Step 3: Extract form context
  const formContext = extractFormContext(captureResult.html);

  // Step 4: Determine analysis method
  let analysisContent: string;
  let analysisMethod: 'html' | 'screenshot';
  let formHash: string | undefined;
  let screenshotBase64: string | undefined;

  if (formContext.hasFormElements) {
    // Use HTML analysis (cheaper, more accurate)
    analysisContent = formContext.cleanedHtml;
    analysisMethod = 'html';
    formHash = computeFormHash(captureResult.html);
  } else {
    // Fall back to screenshot analysis
    try {
      const screenshotResult = await capturePage(url, {
        timeout,
        waitUntil: 'networkidle',
        includeScreenshot: true,
      });

      if (!screenshotResult.screenshot) {
        return {
          success: false,
          error: 'No form elements found and screenshot capture failed',
          code: 'NO_FORM_FOUND',
        };
      }

      analysisContent = ''; // Not used for screenshot mode
      screenshotBase64 = screenshotResult.screenshot;
      analysisMethod = 'screenshot';
    } catch (error) {
      return {
        success: false,
        error: 'No form elements found and screenshot capture failed',
        code: 'NO_FORM_FOUND',
      };
    }
  }

  // Step 5: Get model instance
  let model;
  try {
    model = getModel(provider);
  } catch (error) {
    return {
      success: false,
      error: `Failed to initialize AI provider: ${error instanceof Error ? error.message : 'Unknown error'}`,
      code: 'PROVIDER_ERROR',
    };
  }

  // Step 6: Build prompt
  const userPrompt = buildAnalysisPrompt({
    pageContent: analysisMethod === 'html' ? analysisContent : '',
    isScreenshot: analysisMethod === 'screenshot',
    broker,
    pageTitle: captureResult.title,
    pageUrl: captureResult.url,
  });

  // Step 7: Run LLM analysis with structured output
  try {
    // Build message content based on analysis method
    // For screenshot: use multimodal message with explicit image content part
    // For HTML: use plain text message
    const userMessageContent =
      analysisMethod === 'screenshot' && screenshotBase64
        ? [
            {
              type: 'text' as const,
              text: userPrompt,
            },
            {
              type: 'image' as const,
              // Image must be passed as data URL with proper MIME type
              // Format: data:image/jpeg;base64,<base64-encoded-image-data>
              image: `data:image/jpeg;base64,${screenshotBase64}`,
            },
          ]
        : userPrompt;

    const { object: approach } = await generateObject({
      model,
      schema: RemovalApproachSchema,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        {
          role: 'user',
          content: userMessageContent,
        },
      ],
    });

    // Construct full analysis result
    const result: AnalysisResult = {
      approach,
      pageTitle: captureResult.title,
      analyzedUrl: captureResult.url,
      analysisMethod,
      formHash,
      analyzedAt: new Date().toISOString(),
    };

    return {
      success: true,
      result,
    };
  } catch (error) {
    return {
      success: false,
      error: `AI analysis failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
      code: 'ANALYSIS_FAILED',
    };
  }
}

// Re-export types for convenience
export type { AnalysisResult, RemovalApproach } from './schemas';
