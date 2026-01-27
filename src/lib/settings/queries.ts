/**
 * Settings Query Helpers
 * CRUD operations for user review settings.
 */

import { createClient } from '@/lib/supabase/server';
import type { UserSettingsRow } from '@/types/settings';
import { settingsRowToSettings, type UserSettings } from '@/lib/ai/types';

/**
 * Gets user settings, creating defaults if not exist.
 * Uses upsert pattern to avoid race conditions.
 */
export async function getOrCreateSettings(userId: string): Promise<UserSettings> {
  const supabase = await createClient();

  // Try to get existing
  const { data: existing } = await supabase
    .from('user_settings')
    .select('*')
    .eq('id', userId)
    .single();

  if (existing) {
    return settingsRowToSettings(existing as UserSettingsRow);
  }

  // Create with defaults
  const { data: created, error } = await supabase
    .from('user_settings')
    .insert({
      id: userId,
      require_review: false,
      auto_approve_threshold: 0.90,
    })
    .select()
    .single();

  if (error) {
    // Handle race condition - another request may have created it
    if (error.code === '23505') {
      const { data } = await supabase
        .from('user_settings')
        .select('*')
        .eq('id', userId)
        .single();
      if (data) return settingsRowToSettings(data as UserSettingsRow);
    }
    throw new Error(`Failed to create settings: ${error.message}`);
  }

  return settingsRowToSettings(created as UserSettingsRow);
}

/**
 * Updates user settings. Partial updates supported.
 */
export async function updateSettings(
  userId: string,
  updates: { requireReview?: boolean; autoApproveThreshold?: number }
): Promise<UserSettings> {
  const supabase = await createClient();

  // Convert camelCase to snake_case for database
  const dbUpdates: Record<string, unknown> = {};
  if (updates.requireReview !== undefined) {
    dbUpdates.require_review = updates.requireReview;
  }
  if (updates.autoApproveThreshold !== undefined) {
    dbUpdates.auto_approve_threshold = updates.autoApproveThreshold;
  }

  const { data, error } = await supabase
    .from('user_settings')
    .update(dbUpdates)
    .eq('id', userId)
    .select()
    .single();

  if (error) {
    throw new Error(`Failed to update settings: ${error.message}`);
  }

  return settingsRowToSettings(data as UserSettingsRow);
}
