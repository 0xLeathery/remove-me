/**
 * Approach Query Helpers
 * Common queries for removal approaches.
 */

import { createClient } from '@/lib/supabase/server';
import type { RemovalApproachRow } from '@/types/ai';
import { approachRowToApproach, type RemovalApproach } from '@/lib/ai/types';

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
 * Lists all pending (unapproved) approaches.
 */
export async function listPendingApproaches(): Promise<RemovalApproach[]> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from('removal_approaches')
    .select('*')
    .eq('is_approved', false)
    .order('created_at', { ascending: false });

  if (error || !data) {
    return [];
  }

  return data.map((row) => approachRowToApproach(row as RemovalApproachRow));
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
