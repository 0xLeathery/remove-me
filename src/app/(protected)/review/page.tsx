import { ReviewQueue } from '@/components/review/ReviewQueue';

// Force dynamic rendering - ReviewQueue uses React Query with Supabase
export const dynamic = 'force-dynamic';

export default function ReviewPage() {
  return (
    <div className="container max-w-4xl py-8">
      <div className="mb-8">
        <h1 className="text-3xl font-bold">Review Queue</h1>
        <p className="text-muted-foreground mt-2">
          Review and approve AI-proposed removal approaches before submission.
        </p>
      </div>

      <ReviewQueue />
    </div>
  );
}
