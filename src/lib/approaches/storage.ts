/**
 * Removal Approach Storage
 * CRUD operations for saving and retrieving broker removal approaches.
 */

import { createClient } from '@/lib/supabase/server';
import type { RemovalApproachRow, ApproachVersionRow } from '@/types/ai';
import type { AnalysisResult } from '@/lib/ai/schemas';

export interface SaveApproachParams {
  brokerId: string;
  analysisResult: AnalysisResult;
  userId: string;
}

export interface UpdateApproachParams {
  approachId: string;
  analysisResult: AnalysisResult;
  userId: string;
}

/**
 * Saves a new removal approach for a broker.
 * If an approach already exists for this broker, use updateApproach instead.
 */
export async function saveApproach(params: SaveApproachParams): Promise<{
  success: boolean;
  approachId?: string;
  error?: string;
}> {
  const { brokerId, analysisResult, userId } = params;
  const supabase = await createClient();

  const { approach } = analysisResult;

  const { data, error } = await supabase
    .from('removal_approaches')
    .insert({
      broker_id: brokerId,
      removal_method: approach.removalMethod,
      field_mappings: approach.fields,
      submit_action: approach.submitAction,
      confidence: approach.confidence,
      notes: approach.notes || null,
      form_hash: analysisResult.formHash || null,
      is_approved: false,
      created_by: userId,
    })
    .select('id')
    .single();

  if (error) {
    // Check for unique constraint violation (approach already exists)
    if (error.code === '23505') {
      return {
        success: false,
        error: 'Approach already exists for this broker. Use update instead.',
      };
    }
    return {
      success: false,
      error: `Failed to save approach: ${error.message}`,
    };
  }

  return {
    success: true,
    approachId: data.id,
  };
}

/**
 * Updates an existing removal approach.
 * Creates a version history entry before updating.
 */
export async function updateApproach(params: UpdateApproachParams): Promise<{
  success: boolean;
  versionNumber?: number;
  error?: string;
}> {
  const { approachId, analysisResult, userId } = params;
  const supabase = await createClient();

  // First, get current approach to archive
  const { data: current, error: fetchError } = await supabase
    .from('removal_approaches')
    .select('*')
    .eq('id', approachId)
    .single();

  if (fetchError || !current) {
    return {
      success: false,
      error: 'Approach not found',
    };
  }

  // Get next version number
  const { count } = await supabase
    .from('approach_versions')
    .select('*', { count: 'exact', head: true })
    .eq('approach_id', approachId);

  const nextVersion = (count || 0) + 1;

  // Archive current version
  const { error: archiveError } = await supabase
    .from('approach_versions')
    .insert({
      approach_id: approachId,
      version_number: nextVersion,
      field_mappings: current.field_mappings,
      submit_action: current.submit_action,
      confidence: current.confidence,
      notes: current.notes,
      form_hash: current.form_hash,
    });

  if (archiveError) {
    return {
      success: false,
      error: `Failed to archive version: ${archiveError.message}`,
    };
  }

  // Update with new analysis
  const { approach } = analysisResult;

  const { error: updateError } = await supabase
    .from('removal_approaches')
    .update({
      removal_method: approach.removalMethod,
      field_mappings: approach.fields,
      submit_action: approach.submitAction,
      confidence: approach.confidence,
      notes: approach.notes || null,
      form_hash: analysisResult.formHash || null,
      is_approved: false, // Reset approval on update
      updated_at: new Date().toISOString(),
    })
    .eq('id', approachId);

  if (updateError) {
    return {
      success: false,
      error: `Failed to update approach: ${updateError.message}`,
    };
  }

  return {
    success: true,
    versionNumber: nextVersion + 1,
  };
}

/**
 * Gets the removal approach for a specific broker.
 * Returns null if no approach exists.
 */
export async function getApproachByBrokerId(brokerId: string): Promise<{
  approach: RemovalApproachRow | null;
  error?: string;
}> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from('removal_approaches')
    .select('*')
    .eq('broker_id', brokerId)
    .single();

  if (error && error.code !== 'PGRST116') {
    return {
      approach: null,
      error: `Failed to fetch approach: ${error.message}`,
    };
  }

  return {
    approach: data as RemovalApproachRow | null,
  };
}

/**
 * Gets version history for an approach.
 */
export async function getApproachVersions(approachId: string): Promise<{
  versions: ApproachVersionRow[];
  error?: string;
}> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from('approach_versions')
    .select('*')
    .eq('approach_id', approachId)
    .order('version_number', { ascending: false });

  if (error) {
    return {
      versions: [],
      error: `Failed to fetch versions: ${error.message}`,
    };
  }

  return {
    versions: data as ApproachVersionRow[],
  };
}
