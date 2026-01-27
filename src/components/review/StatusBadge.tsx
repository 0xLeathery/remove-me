import { Badge } from '@/components/ui/badge';
import type { RemovalStatus } from '@/types/settings';

const statusConfig: Record<RemovalStatus, { label: string; variant: 'default' | 'secondary' | 'destructive' | 'outline' }> = {
  pending_review: { label: 'Pending', variant: 'secondary' },
  approved: { label: 'Approved', variant: 'default' },
  rejected: { label: 'Rejected', variant: 'destructive' },
  skipped: { label: 'Skipped', variant: 'outline' },
};

interface StatusBadgeProps {
  status: RemovalStatus;
}

export function StatusBadge({ status }: StatusBadgeProps) {
  const config = statusConfig[status];
  return <Badge variant={config.variant}>{config.label}</Badge>;
}
