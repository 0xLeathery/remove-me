/**
 * Approach Query Helpers
 * Common queries for removal approaches.
 */

import { createClient } from '@/lib/supabase/server';
import type { RemovalApproachRow } from '@/types/ai';
import { approachRowToApproach, type RemovalApproach } from '@/lib/ai/types';
import type { RemovalStatus } from '@/types/settings';
import type { Broker } from '@/lib/brokers/types';

/**
 * Approach with joined broker data for review queue display.
 */
export interface ApproachWithBroker {
  approach: RemovalApproach;
  broker: Broker;
}

/**
 * Finds an approach by broker ID, returning application-level type.
 * Uses approachRowToApproach converter to transform snake_case DB row to camelCase app type.
 */
export async function findApproachByBrokerId(brokerId: string): Promise<RemovalApproach | null> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from('removal_approaches')
    .select('*')
    .eq('broker_id', brokerId)
    .single();

  if (error || !data) {
    return null;
  }

  return approachRowToApproach(data as RemovalApproachRow);
}

/**
 * Lists all pending (unapproved) approaches using status field.
 */
export async function listPendingApproaches(): Promise<RemovalApproach[]> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from('removal_approaches')
    .select('*')
    .eq('status', 'pending_review')
    .order('created_at', { ascending: false });

  if (error || !data) {
    return [];
  }

  return data.map((row) => approachRowToApproach(row as RemovalApproachRow));
}

/**
 * Lists approaches with joined broker data, filtered by status.
 * Orders by confidence DESC for review queue display.
 */
export async function listApproachesWithBrokers(
  status: RemovalStatus | RemovalStatus[]
): Promise<ApproachWithBroker[]> {
  const supabase = await createClient();

  let query = supabase
    .from('removal_approaches')
    .select(`
      *,
      broker:brokers(id, name, domain, opt_out_url, category, opt_out_method, difficulty)
    `)
    .order('confidence', { ascending: false });

  if (Array.isArray(status)) {
    query = query.in('status', status);
  } else {
    query = query.eq('status', status);
  }

  const { data, error } = await query;

  if (error || !data) {
    return [];
  }

  return data.map((row) => ({
    approach: approachRowToApproach(row as RemovalApproachRow),
    broker: row.broker as Broker,
  }));
}

/**
 * Approves one or more approaches. Returns count of successfully approved.
 */
export async function approveApproaches(
  approachIds: string[],
  userId: string
): Promise<{ approved: number; errors: { id: string; error: string }[] }> {
  const supabase = await createClient();
  const errors: { id: string; error: string }[] = [];
  let approved = 0;

  // Use individual updates to track per-item errors
  for (const id of approachIds) {
    const { error } = await supabase
      .from('removal_approaches')
      .update({
        status: 'approved',
        is_approved: true,
        approved_by: userId,
        approved_at: new Date().toISOString(),
      })
      .eq('id', id);

    if (error) {
      errors.push({ id, error: error.message });
    } else {
      approved++;
    }
  }

  return { approved, errors };
}

/**
 * Rejects an approach (hides longer, can revisit after cooldown).
 */
export async function rejectApproach(approachId: string): Promise<void> {
  const supabase = await createClient();

  const { error } = await supabase
    .from('removal_approaches')
    .update({
      status: 'rejected',
      is_approved: false,
      rejected_at: new Date().toISOString(),
    })
    .eq('id', approachId);

  if (error) {
    throw new Error(`Failed to reject approach: ${error.message}`);
  }
}

/**
 * Skips an approach (can revisit immediately in Skipped tab).
 */
export async function skipApproach(approachId: string): Promise<void> {
  const supabase = await createClient();

  const { error } = await supabase
    .from('removal_approaches')
    .update({
      status: 'skipped',
      skipped_at: new Date().toISOString(),
    })
    .eq('id', approachId);

  if (error) {
    throw new Error(`Failed to skip approach: ${error.message}`);
  }
}

/**
 * Lists all approved approaches (community templates).
 */
export async function listApprovedApproaches(): Promise<RemovalApproach[]> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from('removal_approaches')
    .select('*')
    .eq('is_approved', true)
    .order('updated_at', { ascending: false });

  if (error || !data) {
    return [];
  }

  return data.map((row) => approachRowToApproach(row as RemovalApproachRow));
}

/**
 * Checks if an approach exists for a broker.
 */
export async function hasApproach(brokerId: string): Promise<boolean> {
  const supabase = await createClient();

  const { count, error } = await supabase
    .from('removal_approaches')
    .select('*', { count: 'exact', head: true })
    .eq('broker_id', brokerId);

  return !error && (count || 0) > 0;
}

/**
 * Gets approaches created by a specific user.
 */
export async function listUserApproaches(userId: string): Promise<RemovalApproach[]> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from('removal_approaches')
    .select('*')
    .eq('created_by', userId)
    .order('created_at', { ascending: false });

  if (error || !data) {
    return [];
  }

  return data.map((row) => approachRowToApproach(row as RemovalApproachRow));
}
