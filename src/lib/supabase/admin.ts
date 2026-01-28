/**
 * Supabase Admin Client
 *
 * WARNING: This client uses the service role key and bypasses Row Level Security (RLS).
 * Only use for server-side background jobs (Inngest functions) where cookie-based
 * authentication is not available.
 *
 * Never expose this client or the service role key to the browser.
 */

import { createClient, SupabaseClient } from '@supabase/supabase-js';

let adminClient: SupabaseClient | null = null;

/**
 * Creates a Supabase client with admin (service role) privileges.
 * This client bypasses RLS - use only for background jobs like Inngest functions.
 *
 * @returns Supabase client with service role access
 * @throws Error if required environment variables are not set
 */
export function createAdminClient(): SupabaseClient {
  // Reuse existing client if available
  if (adminClient) {
    return adminClient;
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl) {
    throw new Error('NEXT_PUBLIC_SUPABASE_URL environment variable is not set');
  }

  if (!serviceRoleKey) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY environment variable is not set');
  }

  adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  return adminClient;
}
