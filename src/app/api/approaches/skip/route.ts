/**
 * Skip Approach API
 * POST: Skips a single removal approach (revisit soon).
 */

import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { z } from 'zod';
import { skipApproach } from '@/lib/approaches/queries';

const SkipRequestSchema = z.object({
  approachId: z.string().uuid(),
});

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    const body = await request.json();
    const validation = SkipRequestSchema.safeParse(body);

    if (!validation.success) {
      return NextResponse.json(
        { error: 'Invalid request', details: validation.error.format() },
        { status: 400 }
      );
    }

    await skipApproach(validation.data.approachId);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Skip error:', error);
    return NextResponse.json(
      { error: 'Failed to skip approach' },
      { status: 500 }
    );
  }
}
