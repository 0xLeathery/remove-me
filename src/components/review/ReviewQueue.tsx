'use client';

import { CheckCheck, Inbox } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ApproachCard } from './ApproachCard';
import {
  useApproaches,
  useApproveApproaches,
  useRejectApproach,
  useSkipApproach,
} from '@/lib/approaches/hooks';
import { toast } from 'sonner';

/**
 * ReviewQueue displays pending and skipped approaches in tabs.
 * Provides batch "Approve All" and individual approve/skip/reject actions.
 * Sorted by confidence (high to low).
 */
export function ReviewQueue() {
  // Fetch pending and skipped separately for tab counts
  const {
    data: pendingData,
    isLoading: pendingLoading,
    error: pendingError,
  } = useApproaches('pending_review');

  const {
    data: skippedData,
    isLoading: skippedLoading,
    error: skippedError,
  } = useApproaches('skipped');

  const approveMutation = useApproveApproaches();
  const rejectMutation = useRejectApproach();
  const skipMutation = useSkipApproach();

  const pending = pendingData || [];
  const skipped = skippedData || [];

  const handleApprove = async (approachId: string) => {
    try {
      await approveMutation.mutateAsync([approachId]);
      toast.success('Approach approved');
    } catch {
      toast.error('Failed to approve approach');
    }
  };

  const handleApproveAll = async () => {
    if (pending.length === 0) return;
    try {
      const ids = pending.map((item) => item.approach.id);
      const result = await approveMutation.mutateAsync(ids);
      toast.success(`Approved ${result.approved} approach${result.approved !== 1 ? 'es' : ''}`);
    } catch {
      toast.error('Failed to approve approaches');
    }
  };

  const handleReject = async (approachId: string) => {
    try {
      await rejectMutation.mutateAsync(approachId);
      toast.success('Approach rejected');
    } catch {
      toast.error('Failed to reject approach');
    }
  };

  const handleSkip = async (approachId: string) => {
    try {
      await skipMutation.mutateAsync(approachId);
      toast.success('Approach skipped');
    } catch {
      toast.error('Failed to skip approach');
    }
  };

  const isLoading = pendingLoading || skippedLoading;
  const error = pendingError || skippedError;

  if (error) {
    return (
      <div className="text-center py-12">
        <p className="text-destructive">Failed to load approaches. Please try again.</p>
      </div>
    );
  }

  return (
    <Tabs defaultValue="pending" className="w-full">
      <div className="flex items-center justify-between mb-4">
        <TabsList>
          <TabsTrigger value="pending" className="gap-2">
            Pending
            {!isLoading && pending.length > 0 && (
              <span className="bg-primary/10 text-primary px-2 py-0.5 rounded-full text-xs">
                {pending.length}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="skipped" className="gap-2">
            Skipped
            {!isLoading && skipped.length > 0 && (
              <span className="bg-muted text-muted-foreground px-2 py-0.5 rounded-full text-xs">
                {skipped.length}
              </span>
            )}
          </TabsTrigger>
        </TabsList>

        {/* Approve All button */}
        {pending.length > 1 && (
          <Button
            onClick={handleApproveAll}
            disabled={approveMutation.isPending}
          >
            <CheckCheck className="h-4 w-4 mr-2" />
            {approveMutation.isPending ? 'Approving...' : `Approve All (${pending.length})`}
          </Button>
        )}
      </div>

      {/* Loading state */}
      {isLoading && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-[200px] w-full rounded-xl" />
          ))}
        </div>
      )}

      {/* Pending tab */}
      <TabsContent value="pending">
        {!isLoading && pending.length === 0 && (
          <div className="text-center py-12">
            <Inbox className="h-12 w-12 mx-auto text-muted-foreground/50 mb-4" />
            <p className="text-muted-foreground">No pending approaches to review.</p>
            <p className="text-sm text-muted-foreground mt-1">
              Run AI analysis on brokers to generate removal approaches.
            </p>
          </div>
        )}

        {!isLoading && pending.length > 0 && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {pending.map((item) => (
              <ApproachCard
                key={item.approach.id}
                approach={item.approach}
                broker={item.broker}
                onApprove={() => handleApprove(item.approach.id)}
                onSkip={() => handleSkip(item.approach.id)}
                onReject={() => handleReject(item.approach.id)}
                isApproving={approveMutation.isPending}
                isSkipping={skipMutation.isPending}
                isRejecting={rejectMutation.isPending}
              />
            ))}
          </div>
        )}
      </TabsContent>

      {/* Skipped tab */}
      <TabsContent value="skipped">
        {!isLoading && skipped.length === 0 && (
          <div className="text-center py-12">
            <p className="text-muted-foreground">No skipped approaches.</p>
          </div>
        )}

        {!isLoading && skipped.length > 0 && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {skipped.map((item) => (
              <ApproachCard
                key={item.approach.id}
                approach={item.approach}
                broker={item.broker}
                onApprove={() => handleApprove(item.approach.id)}
                onSkip={() => {}} // Already skipped, no-op
                onReject={() => handleReject(item.approach.id)}
                isApproving={approveMutation.isPending}
                isRejecting={rejectMutation.isPending}
              />
            ))}
          </div>
        )}
      </TabsContent>
    </Tabs>
  );
}
