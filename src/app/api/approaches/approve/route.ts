/**
 * Approve Approaches API
 * POST: Batch approve one or more removal approaches.
 */

import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { z } from 'zod';
import { approveApproaches } from '@/lib/approaches/queries';

const ApproveRequestSchema = z.object({
  approachIds: z.array(z.string().uuid()).min(1).max(100),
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

    // Parse and validate body
    const body = await request.json();
    const validation = ApproveRequestSchema.safeParse(body);

    if (!validation.success) {
      return NextResponse.json(
        { error: 'Invalid request', details: validation.error.format() },
        { status: 400 }
      );
    }

    const { approachIds } = validation.data;
    const result = await approveApproaches(approachIds, user.id);

    return NextResponse.json({
      success: true,
      approved: result.approved,
      errors: result.errors.length > 0 ? result.errors : undefined,
    });
  } catch (error) {
    console.error('Approve error:', error);
    return NextResponse.json(
      { error: 'Failed to approve approaches' },
      { status: 500 }
    );
  }
}
