'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { createClient } from '@/lib/supabase/client';
import type { RemovalStatus } from '@/types/settings';
import type { ApproachWithBroker } from '@/lib/approaches/queries';
import type { RemovalApproach, FieldMapping, SubmitAction, RemovalMethod } from '@/lib/ai/types';
import type { Broker, BrokerCategory, OptOutMethod, Difficulty } from '@/lib/brokers/types';

/**
 * Raw broker data from Supabase join (snake_case).
 */
interface BrokerJoinRow {
  id: string;
  name: string;
  domain: string;
  opt_out_url: string | null;
  category: BrokerCategory;
  opt_out_method: OptOutMethod;
  difficulty: Difficulty;
}

/**
 * Raw approach row from Supabase (snake_case).
 */
interface ApproachRow {
  id: string;
  broker_id: string;
  removal_method: string;
  field_mappings: FieldMapping[] | null;
  submit_action: SubmitAction;
  confidence: number;
  notes: string | null;
  form_hash: string | null;
  is_approved: boolean;
  approved_by: string | null;
  approved_at: string | null;
  status: string;
  rejected_at: string | null;
  skipped_at: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  broker: BrokerJoinRow;
}

/**
 * Fetches approaches with broker data, filtered by status.
 * Results are sorted by confidence (high to low).
 */
export function useApproaches(status: RemovalStatus | RemovalStatus[]) {
  const supabase = createClient();

  return useQuery({
    queryKey: ['approaches', status],
    queryFn: async (): Promise<ApproachWithBroker[]> => {
      let query = supabase
        .from('removal_approaches')
        .select(`
          *,
          broker:brokers(id, name, domain, opt_out_url, category, opt_out_method, difficulty)
        `)
        .order('confidence', { ascending: false });

      if (Array.isArray(status)) {
        query = query.in('status', status);
      } else {
        query = query.eq('status', status);
      }

      const { data, error } = await query;

      if (error) throw error;
      if (!data) return [];

      // Transform to app types (snake_case DB to camelCase app)
      return (data as ApproachRow[]).map((row) => ({
        approach: {
          id: row.id,
          brokerId: row.broker_id,
          removalMethod: row.removal_method as RemovalMethod,
          fieldMappings: row.field_mappings || [],
          submitAction: row.submit_action,
          confidence: row.confidence,
          notes: row.notes,
          formHash: row.form_hash,
          isApproved: row.is_approved,
          approvedBy: row.approved_by,
          approvedAt: row.approved_at,
          status: row.status as RemovalStatus,
          rejectedAt: row.rejected_at,
          skippedAt: row.skipped_at,
          createdBy: row.created_by,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        } as RemovalApproach,
        broker: {
          id: row.broker.id,
          name: row.broker.name,
          domain: row.broker.domain,
          optOutUrl: row.broker.opt_out_url,
          category: row.broker.category,
          optOutMethod: row.broker.opt_out_method,
          difficulty: row.broker.difficulty,
        } as Broker,
      }));
    },
    staleTime: 5 * 60 * 1000, // 5 minutes
  });
}

/**
 * Mutation for approving approaches (single or batch).
 */
export function useApproveApproaches() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (approachIds: string[]) => {
      const res = await fetch('/api/approaches/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approachIds }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Failed to approve');
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['approaches'] });
    },
  });
}

/**
 * Mutation for rejecting an approach.
 */
export function useRejectApproach() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (approachId: string) => {
      const res = await fetch('/api/approaches/reject', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approachId }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Failed to reject');
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['approaches'] });
    },
  });
}

/**
 * Mutation for skipping an approach.
 */
export function useSkipApproach() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (approachId: string) => {
      const res = await fetch('/api/approaches/skip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approachId }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Failed to skip');
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['approaches'] });
    },
  });
}
