/**
 * Broker Page Analysis API
 * POST: Analyzes a broker's opt-out page and optionally saves the approach.
 *
 * Uses app-level AI configuration via environment variables:
 *   AI_PROVIDER=anthropic|openai|google|ollama
 *   ANTHROPIC_API_KEY / OPENAI_API_KEY / GOOGLE_GENERATIVE_AI_API_KEY
 */

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { analyzeBrokerPage } from '@/lib/ai/analyze-page';
import { checkProviderConfig } from '@/lib/ai/providers';
import { saveApproach, updateApproach, getApproachByBrokerId } from '@/lib/approaches/storage';
import { z } from 'zod';
import type { BrokerRow } from '@/lib/brokers/types';
import { brokerRowToBroker } from '@/lib/brokers/types';

// Request validation schema
const AnalyzeRequestSchema = z.object({
  brokerId: z.string().uuid(),
  url: z.string().url().optional(), // Override broker's opt_out_url
  saveApproach: z.boolean().default(false),
  forceReanalyze: z.boolean().default(false),
});

// Configure for longer timeout (Playwright + LLM)
export const maxDuration = 60;

/**
 * POST /api/analyze
 * Analyzes a broker's opt-out page using the app-level AI provider.
 */
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  // Check if AI provider is configured at app level
  const providerCheck = checkProviderConfig();
  if (!providerCheck.configured) {
    return NextResponse.json({
      error: 'AI provider not configured. Please set AI_PROVIDER and API key environment variables.',
      details: providerCheck.error,
    }, { status: 500 });
  }

  // Parse request body
  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const parseResult = AnalyzeRequestSchema.safeParse(body);
  if (!parseResult.success) {
    return NextResponse.json({
      error: 'Validation failed',
      details: parseResult.error.flatten(),
    }, { status: 400 });
  }

  const { brokerId, url: urlOverride, saveApproach: shouldSave, forceReanalyze } = parseResult.data;

  // Get broker info
  const { data: brokerRow, error: brokerError } = await supabase
    .from('brokers')
    .select('*')
    .eq('id', brokerId)
    .single();

  if (brokerError || !brokerRow) {
    return NextResponse.json({ error: 'Broker not found' }, { status: 404 });
  }

  const broker = brokerRowToBroker(brokerRow as BrokerRow);

  // Determine URL to analyze
  const analysisUrl = urlOverride || broker.optOutUrl;
  if (!analysisUrl) {
    return NextResponse.json({
      error: 'No opt-out URL available for this broker',
    }, { status: 400 });
  }

  // Check for existing approach (unless forced)
  if (!forceReanalyze) {
    const { approach: existing } = await getApproachByBrokerId(brokerId);
    if (existing && existing.is_approved) {
      return NextResponse.json({
        success: true,
        message: 'Approved approach already exists',
        approach: existing,
        cached: true,
      });
    }
  }

  // Run analysis using app-level AI configuration
  const analysisResult = await analyzeBrokerPage({
    url: analysisUrl,
    broker,
  });

  if (!analysisResult.success) {
    return NextResponse.json({
      error: analysisResult.error,
      code: analysisResult.code,
    }, { status: 500 });
  }

  // Optionally save the approach
  let savedApproachId: string | undefined;
  if (shouldSave) {
    // Check if approach exists
    const { approach: existing } = await getApproachByBrokerId(brokerId);

    if (existing) {
      // Update existing approach
      const updateResult = await updateApproach({
        approachId: existing.id,
        analysisResult: analysisResult.result,
        userId: user.id,
      });

      if (!updateResult.success) {
        console.error('Failed to update approach:', updateResult.error);
      } else {
        savedApproachId = existing.id;
      }
    } else {
      // Save new approach
      const saveResult = await saveApproach({
        brokerId,
        analysisResult: analysisResult.result,
        userId: user.id,
      });

      if (!saveResult.success) {
        console.error('Failed to save approach:', saveResult.error);
      } else {
        savedApproachId = saveResult.approachId;
      }
    }
  }

  return NextResponse.json({
    success: true,
    result: analysisResult.result,
    savedApproachId,
    cached: false,
  });
}
