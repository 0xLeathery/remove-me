/**
 * Start Submissions API
 * POST /api/submissions/start
 * Triggers batch submission of approved approaches.
 */

import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { inngest } from '@/inngest/client';
import { z } from 'zod';

const RequestSchema = z.object({
  approachIds: z.array(z.string().uuid()).min(1).max(100),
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

    const { approachIds } = parseResult.data;

    // Verify all approaches are approved and belong to user or are shared
    const { data: approaches, error: approachError } = await supabase
      .from('removal_approaches')
      .select('id, status')
      .in('id', approachIds);

    if (approachError) {
      return NextResponse.json(
        { error: 'Failed to verify approaches' },
        { status: 500 }
      );
    }

    // Filter to only approved approaches
    const approvedIds = approaches
      ?.filter(a => a.status === 'approved')
      .map(a => a.id) || [];

    if (approvedIds.length === 0) {
      return NextResponse.json(
        { error: 'No approved approaches to submit' },
        { status: 400 }
      );
    }

    // Trigger batch submission via Inngest
    await inngest.send({
      name: 'submission/batch.started',
      data: {
        userId: user.id,
        approachIds: approvedIds,
      },
    });

    return NextResponse.json({
      success: true,
      message: `Started submission of ${approvedIds.length} approaches`,
      approachCount: approvedIds.length,
    });
  } catch (error) {
    console.error('Start submissions error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
