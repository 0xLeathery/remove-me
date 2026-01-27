/**
 * Settings API Route
 * GET: Retrieve user settings (creates defaults if needed)
 * PATCH: Update user review preferences
 */

import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { z } from 'zod';
import { getOrCreateSettings, updateSettings } from '@/lib/settings/queries';

/**
 * GET /api/settings
 * Returns user settings, creating defaults if they don't exist.
 */
export async function GET() {
  try {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    const settings = await getOrCreateSettings(user.id);

    return NextResponse.json({ settings });
  } catch (error) {
    console.error('Settings GET error:', error);
    return NextResponse.json(
      { error: 'Failed to retrieve settings' },
      { status: 500 }
    );
  }
}

// Validation schema for PATCH body
const UpdateSettingsSchema = z.object({
  requireReview: z.boolean().optional(),
  autoApproveThreshold: z.number().min(0.5).max(1.0).optional(),
});

/**
 * PATCH /api/settings
 * Updates user settings with partial data.
 */
export async function PATCH(request: Request) {
  try {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    // Parse and validate body
    const body = await request.json();
    const validation = UpdateSettingsSchema.safeParse(body);

    if (!validation.success) {
      return NextResponse.json(
        { error: 'Invalid request', details: validation.error.format() },
        { status: 400 }
      );
    }

    // Ensure settings exist first
    await getOrCreateSettings(user.id);

    // Apply updates
    const settings = await updateSettings(user.id, validation.data);

    return NextResponse.json({ success: true, settings });
  } catch (error) {
    console.error('Settings PATCH error:', error);
    return NextResponse.json(
      { error: 'Failed to update settings' },
      { status: 500 }
    );
  }
}
