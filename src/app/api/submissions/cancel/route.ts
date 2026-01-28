/**
 * Cancel Submissions API
 * POST /api/submissions/cancel
 * Cancels pending/submitting submissions.
 */

import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { z } from 'zod';

const RequestSchema = z.object({
  submissionIds: z.array(z.string().uuid()).min(1).max(100).optional(),
  cancelAll: z.boolean().optional(),
});

export async function POST(request: Request) {
  try {
    const supabase = await createClient();

    // Check authentication
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    // Parse and validate request
    const body = await request.json();
    const parseResult = RequestSchema.safeParse(body);

    if (!parseResult.success) {
      return NextResponse.json(
        { error: 'Invalid request', details: parseResult.error.issues },
        { status: 400 }
      );
    }

    const { submissionIds, cancelAll } = parseResult.data;

    if (!submissionIds && !cancelAll) {
      return NextResponse.json(
        { error: 'Must provide submissionIds or cancelAll: true' },
        { status: 400 }
      );
    }

    let query = supabase
      .from('submissions')
      .update({
        status: 'cancelled',
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', user.id)
      .in('status', ['pending', 'submitting']);  // Only cancel pending/submitting

    if (submissionIds) {
      query = query.in('id', submissionIds);
    }

    const { data, error: updateError } = await query.select('id');

    if (updateError) {
      return NextResponse.json(
        { error: 'Failed to cancel submissions' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      cancelledCount: data?.length || 0,
      cancelledIds: data?.map(s => s.id) || [],
    });
  } catch (error) {
    console.error('Cancel submissions error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
