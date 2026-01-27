# Phase 4: User Review - Research

**Researched:** 2026-01-28
**Domain:** Approval workflow UI with React Query state management
**Confidence:** HIGH

## Summary

This phase adds an approval workflow for AI-proposed removal requests. The codebase already has solid foundations: `removal_approaches` table with `is_approved` field, React Query patterns in `BrokerList.tsx`, Zustand store patterns in `wizard-store.ts`, and shadcn components. The main additions needed are: (1) user settings table for review mode toggle, (2) status fields on approaches for rejected/skipped, (3) approval API routes, and (4) review UI components.

The existing `RemovalApproach` type already has `isApproved`, `approvedBy`, and `approvedAt` fields. The approach storage already resets `is_approved` on update. We need to add status tracking for the full workflow (pending_review, approved, rejected, skipped) and user settings for the review mode preference.

**Primary recommendation:** Extend existing `removal_approaches` table with `status` enum, add `user_settings` table for review preferences, create approval API routes following the existing `/api/analyze` pattern, and build review UI reusing Card/Badge components.

## Existing Patterns

### Database Patterns
| Pattern | Location | How to Reuse |
|---------|----------|--------------|
| User-linked tables | `001_profiles.sql` | Use same RLS pattern for `user_settings` |
| Shared read RLS | `006_removal_approaches.sql` | Already in place for approaches |
| UNIQUE constraint | `removal_approaches(broker_id)` | One active approach per broker |
| Triggers for audit | `archive_approach_on_update` | Existing version history |
| Updated_at trigger | `update_updated_at()` | Reuse for settings table |

### Type Conversion Patterns
| Pattern | Location | How to Reuse |
|---------|----------|--------------|
| Row to App type | `approachRowToApproach()` | Create similar for settings |
| camelCase/snake_case | All types files | Same pattern for new types |
| Zod validation | `AnalyzeRequestSchema` | Same pattern for approval endpoints |

### React Query Patterns
| Pattern | Location | How to Reuse |
|---------|----------|--------------|
| `useQuery` with queryKey | `BrokerList.tsx:31-43` | Same pattern for approaches list |
| 5-minute staleTime | `BrokerList.tsx:42` | Consistent caching strategy |
| Loading/error states | `BrokerList.tsx:102-117` | Same UI patterns |
| Pagination | `BrokerList.tsx:141-165` | Can adapt for queue view |

### API Route Patterns
| Pattern | Location | How to Reuse |
|---------|----------|--------------|
| Auth check | `/api/analyze/route.ts:36-40` | Same auth pattern |
| Zod body validation | `/api/analyze/route.ts:52-65` | Same validation approach |
| Error responses | `/api/analyze/route.ts` | Consistent error shape |

### Store Patterns
| Pattern | Location | How to Reuse |
|---------|----------|--------------|
| Zustand persist | `wizard-store.ts` | Can use for UI state (not settings) |
| Simple actions | `setStep`, `updateData` | Similar for review UI state |

### UI Component Patterns
| Pattern | Location | How to Reuse |
|---------|----------|--------------|
| Card layout | `BrokerCard.tsx` | Extend for ApproachCard |
| Badge variants | `badge.tsx` | Use for status badges |
| Color mappings | `BrokerCard.tsx:17-67` | Same pattern for approach status |
| External links | `BrokerCard.tsx:103-113` | Same for broker links |

## Schema Changes

### 1. Add Status to removal_approaches

```sql
-- Add status enum and field (migration 007_removal_status.sql)
CREATE TYPE removal_status AS ENUM (
  'pending_review',  -- Awaiting user approval
  'approved',        -- User approved, ready for submission
  'rejected',        -- User rejected, hidden longer
  'skipped'          -- User skipped, can revisit soon
);

ALTER TABLE removal_approaches
ADD COLUMN status removal_status DEFAULT 'pending_review';

-- Migrate existing data
UPDATE removal_approaches
SET status = CASE
  WHEN is_approved = true THEN 'approved'::removal_status
  ELSE 'pending_review'::removal_status
END;

-- Add timestamps for status changes
ALTER TABLE removal_approaches
ADD COLUMN rejected_at TIMESTAMPTZ,
ADD COLUMN skipped_at TIMESTAMPTZ;

-- Index for status queries
CREATE INDEX idx_removal_approaches_status ON removal_approaches (status);
```

### 2. Create user_settings Table

```sql
-- User settings for review preferences (migration 008_user_settings.sql)
CREATE TABLE user_settings (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  require_review BOOLEAN DEFAULT FALSE,  -- FALSE = auto-approve high confidence
  auto_approve_threshold FLOAT DEFAULT 0.90,  -- 90% confidence threshold
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT valid_threshold CHECK (
    auto_approve_threshold >= 0.5 AND auto_approve_threshold <= 1.0
  )
);

-- RLS: Users can only access own settings
ALTER TABLE user_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view own settings"
  ON user_settings FOR SELECT
  USING (auth.uid() = id);

CREATE POLICY "Users can insert own settings"
  ON user_settings FOR INSERT
  WITH CHECK (auth.uid() = id);

CREATE POLICY "Users can update own settings"
  ON user_settings FOR UPDATE
  USING (auth.uid() = id);

-- Auto-create settings on profile creation (update handle_new_user trigger)
-- Or create on first access via upsert pattern

CREATE TRIGGER user_settings_updated_at
  BEFORE UPDATE ON user_settings
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
```

### 3. Type Definitions

```typescript
// src/types/settings.ts
export type RemovalStatus = 'pending_review' | 'approved' | 'rejected' | 'skipped';

export interface UserSettingsRow {
  id: string;
  require_review: boolean;
  auto_approve_threshold: number;
  created_at: string;
  updated_at: string;
}

export interface UserSettings {
  id: string;
  requireReview: boolean;
  autoApproveThreshold: number;
  createdAt: string;
  updatedAt: string;
}

// Update existing RemovalApproachRow
export interface RemovalApproachRow {
  // ... existing fields ...
  status: RemovalStatus;
  rejected_at: string | null;
  skipped_at: string | null;
}
```

## API Routes

### 1. POST /api/approaches/approve

Approve single or batch approaches.

```typescript
// Request schema
const ApproveRequestSchema = z.object({
  approachIds: z.array(z.string().uuid()).min(1).max(100),
});

// Response
{
  success: boolean;
  approved: number;
  errors?: { id: string; error: string }[];
}
```

### 2. POST /api/approaches/reject

Reject an approach (hide longer).

```typescript
const RejectRequestSchema = z.object({
  approachId: z.string().uuid(),
});

// Response
{
  success: boolean;
}
```

### 3. POST /api/approaches/skip

Skip an approach (can revisit soon).

```typescript
const SkipRequestSchema = z.object({
  approachId: z.string().uuid(),
});

// Response
{
  success: boolean;
}
```

### 4. POST /api/approaches/reanalyze

Trigger fresh AI analysis for an approach.

```typescript
const ReanalyzeRequestSchema = z.object({
  approachId: z.string().uuid(),
});

// Response
{
  success: boolean;
  result?: AnalysisResult;
}
```

### 5. GET /api/settings

Get user settings (create defaults if not exist).

```typescript
// Response
{
  settings: UserSettings;
}
```

### 6. PATCH /api/settings

Update user settings.

```typescript
const UpdateSettingsSchema = z.object({
  requireReview: z.boolean().optional(),
  autoApproveThreshold: z.number().min(0.5).max(1.0).optional(),
});

// Response
{
  success: boolean;
  settings: UserSettings;
}
```

## UI Components

### 1. New shadcn Components Needed

Add these via `npx shadcn@latest add [component]`:

| Component | Purpose |
|-----------|---------|
| `tabs` | Pending / Skipped tabs in review queue |
| `collapsible` | Expand/collapse approach details |
| `switch` | Toggle for require_review setting |
| `progress` | Confidence percentage display (optional) |

### 2. Component Structure

```
src/components/review/
  ReviewQueue.tsx       # Main review page component
  ApproachCard.tsx      # Single approach display (summary + expand)
  ApproachDetails.tsx   # Expanded view with full details
  SubmissionPreview.tsx # Preview of what will be submitted
  ReviewSettings.tsx    # Settings modal/section for review mode
  StatusBadge.tsx       # Badge for pending/approved/rejected/skipped

src/lib/approaches/
  hooks.ts              # useApproaches, useApprove, useSettings hooks
```

### 3. ApproachCard Pattern

Follow `BrokerCard.tsx` structure with additions:

```typescript
interface ApproachCardProps {
  approach: RemovalApproach;
  broker: Broker;  // Joined data
  onApprove: () => void;
  onSkip: () => void;
  onReject: () => void;
  onReanalyze: () => void;
}

// Summary view shows:
// - Broker name
// - Method type badge (web_form, email, etc.)
// - Field count badge (e.g., "5 fields")
// - Confidence percentage
// - Approve/Skip buttons

// Expanded view shows:
// - All field mappings
// - Submit action details
// - AI notes if any
// - Link to actual broker removal page
// - "Preview Submission" button
// - Reject button (more hidden)
```

### 4. Review Queue Layout

```typescript
// Tabs: "Pending" | "Skipped"
// Sort: Confidence high to low (default)
// Filter: By method type (Claude's discretion)

// Pending tab:
// - List of ApproachCards sorted by confidence DESC
// - "Approve All" button at top
// - Count badge on tab

// Skipped tab:
// - List of skipped approaches
// - Can approve or re-analyze from here
// - Count badge on tab
```

## Key Implementation Notes

### 1. Auto-Approve Logic

When review is disabled (default behavior), automatically set status to 'approved' for high-confidence approaches:

```typescript
// In /api/analyze when saveApproach is true
if (!userSettings.requireReview && approach.confidence >= userSettings.autoApproveThreshold) {
  // Set status = 'approved' directly
} else {
  // Set status = 'pending_review'
}
```

### 2. Rejected vs Skipped Timing

| Status | Visibility | Can Revisit After |
|--------|------------|-------------------|
| skipped | Appears in Skipped tab | Immediately |
| rejected | Hidden from main view | 7 days (show "Re-analyze" option) |

Implement with timestamp comparison in queries:

```typescript
// Show rejected items older than 7 days in a "Previously Rejected" section
const REJECTION_COOLDOWN = 7 * 24 * 60 * 60 * 1000; // 7 days in ms
```

### 3. React Query Mutations

```typescript
// Use useMutation for approve/reject/skip actions
const approveMutation = useMutation({
  mutationFn: (ids: string[]) => fetch('/api/approaches/approve', {
    method: 'POST',
    body: JSON.stringify({ approachIds: ids }),
  }),
  onSuccess: () => {
    queryClient.invalidateQueries({ queryKey: ['approaches'] });
  },
});
```

### 4. Batch Approve All

One-click "Approve All" should:
1. Get all pending approach IDs from current query
2. Call batch approve endpoint
3. Invalidate queries
4. Show toast with count

### 5. Joining Broker Data

Approaches need broker info for display. Options:
- Join in query: `removal_approaches.broker_id -> brokers`
- Separate queries + client merge
- Recommend: Join in database query for efficiency

```sql
SELECT ra.*, b.name as broker_name, b.domain, b.opt_out_url
FROM removal_approaches ra
JOIN brokers b ON ra.broker_id = b.id
WHERE ra.status = 'pending_review'
ORDER BY ra.confidence DESC;
```

### 6. No Confirmation Dialogs

Per CONTEXT.md decisions:
- One-click approve (no confirmation)
- One-click "Approve All" (no confirmation)
- Skip/reject also no confirmation

Use immediate action + toast for feedback.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Expandable cards | Custom animation | shadcn Collapsible | Handles accessibility, animations |
| Tab navigation | Custom state | shadcn Tabs | Keyboard navigation, aria attributes |
| Toggle switch | Custom checkbox | shadcn Switch | Standard form control |
| Optimistic updates | Manual state | React Query mutations | Built-in rollback on error |

## Common Pitfalls

### Pitfall 1: Race Condition on Batch Approve
**What goes wrong:** User clicks "Approve All" while list is updating
**Why it happens:** Query data may be stale
**How to avoid:** Disable button during mutation, use mutation's `isPending` state
**Warning signs:** Partial approvals, inconsistent counts

### Pitfall 2: Status Enum Migration
**What goes wrong:** Existing `is_approved` boolean conflicts with new `status` enum
**Why it happens:** Data migration not handled properly
**How to avoid:** Migrate data in same transaction as schema change
**Warning signs:** NULL status values, constraint violations

### Pitfall 3: Settings Default Race
**What goes wrong:** User hits review page before settings exist
**Why it happens:** Settings table not auto-populated
**How to avoid:** Use upsert pattern in GET /api/settings, create defaults on first access
**Warning signs:** NULL settings errors, 404 on settings endpoint

### Pitfall 4: Stale Query After Approval
**What goes wrong:** Approved item still shows in pending list
**Why it happens:** Query cache not invalidated
**How to avoid:** Always `invalidateQueries` after mutations
**Warning signs:** Items appearing in wrong tabs

## Code Examples

### Query for Pending Approaches with Broker Join

```typescript
// src/lib/approaches/queries.ts
export async function listPendingApproachesWithBrokers(): Promise<ApproachWithBroker[]> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from('removal_approaches')
    .select(`
      *,
      broker:brokers(id, name, domain, opt_out_url, category, opt_out_method)
    `)
    .eq('status', 'pending_review')
    .order('confidence', { ascending: false });

  if (error || !data) {
    return [];
  }

  return data.map((row) => ({
    approach: approachRowToApproach(row as RemovalApproachRow),
    broker: brokerRowToBroker(row.broker as BrokerRow),
  }));
}
```

### Approve Mutation Hook

```typescript
// src/lib/approaches/hooks.ts
import { useMutation, useQueryClient } from '@tanstack/react-query';

export function useApproveApproaches() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (approachIds: string[]) => {
      const res = await fetch('/api/approaches/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approachIds }),
      });
      if (!res.ok) throw new Error('Failed to approve');
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['approaches'] });
    },
  });
}
```

### Settings Upsert Pattern

```typescript
// src/lib/settings/queries.ts
export async function getOrCreateSettings(userId: string): Promise<UserSettings> {
  const supabase = await createClient();

  // Try to get existing
  const { data: existing } = await supabase
    .from('user_settings')
    .select('*')
    .eq('id', userId)
    .single();

  if (existing) {
    return settingsRowToSettings(existing);
  }

  // Create with defaults
  const { data: created, error } = await supabase
    .from('user_settings')
    .insert({
      id: userId,
      require_review: false,
      auto_approve_threshold: 0.90,
    })
    .select()
    .single();

  if (error) throw new Error(`Failed to create settings: ${error.message}`);
  return settingsRowToSettings(created);
}
```

## Open Questions

1. **Approach-Broker Relationship**
   - What we know: One approach per broker (UNIQUE constraint)
   - What's unclear: Should we show brokers without approaches in queue?
   - Recommendation: Only show brokers that have been analyzed (have approach)

2. **Confidence Display Precision**
   - What we know: Store as float 0-1, display as percentage
   - What's unclear: How many decimal places to show (87% vs 87.3%)
   - Recommendation: Round to nearest integer (87%)

3. **Tab Counts**
   - What we know: Need counts for Pending and Skipped tabs
   - What's unclear: Should counts update in real-time?
   - Recommendation: Update on query refetch, not websockets (overkill for v1)

## Sources

### Primary (HIGH confidence)
- `src/lib/approaches/storage.ts` - Existing approach CRUD patterns
- `src/lib/approaches/queries.ts` - Existing query patterns
- `supabase/migrations/006_removal_approaches.sql` - Schema structure
- `src/components/brokers/BrokerList.tsx` - React Query patterns
- `src/components/brokers/BrokerCard.tsx` - Card component patterns

### Secondary (MEDIUM confidence)
- `.planning/phases/04-user-review/04-CONTEXT.md` - User decisions
- `.planning/STATE.md` - Prior technical decisions

## Metadata

**Confidence breakdown:**
- Schema changes: HIGH - Follows established patterns exactly
- API routes: HIGH - Same patterns as /api/analyze
- UI components: HIGH - Extends existing Card/Badge patterns
- React Query: HIGH - Documented in BrokerList.tsx

**Research date:** 2026-01-28
**Valid until:** 2026-02-28 (stable patterns, 30 days)
