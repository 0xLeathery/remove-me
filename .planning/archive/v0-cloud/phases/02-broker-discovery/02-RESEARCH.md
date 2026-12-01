# Phase 2: Broker Discovery - Research

**Researched:** 2026-01-27
**Domain:** Data broker database management, removal process metadata, and broker discovery
**Confidence:** MEDIUM

## Summary

Phase 2 requires building a comprehensive database of data brokers with removal process information. Research reveals three key aspects: (1) the data broker landscape in 2026 is well-documented through state registries (California, Texas, Vermont, Oregon) with 750+ unique brokers identified, (2) California's DELETE Act and DROP platform (effective August 2026) creates a new paradigm where a single opt-out can reach all registered brokers, and (3) opt-out methods fall into predictable categories (web form, email, phone verification, document upload).

The primary challenge is structuring broker metadata to support both the initial seeded database (50-100 brokers) and future discovery of new brokers. The existing Supabase stack from Phase 1 is suitable for this, with Postgres full-text search and the pg_trgm extension providing broker search capabilities.

**Primary recommendation:** Seed database with well-documented brokers from established sources (Privacy Rights Clearinghouse, Incogni guides, Big-Ass-Data-Broker-Opt-Out-List), structure removal metadata by opt-out method type (web_form, email, phone, mail, api), and use SerpApi/Serper for web search discovery of new brokers.

## Standard Stack

The established libraries/tools for this domain:

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| @supabase/supabase-js | ^2.93.x | Database for broker data | Already in project, RLS for user-specific data |
| pg_trgm (extension) | native | Fuzzy broker name search | PostgreSQL extension, works with Supabase |
| serper-api | npm | Web search for broker discovery | Cheapest SERP API ($0.30/1K), fast (1-2s) |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| zod | ^3.x | Broker metadata validation | Already in project, validate broker schema |
| tanstack-query | ^5.x | Broker list caching | Client-side cache, refetch on stale |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Serper API | SerpApi | SerpApi more established but 50x more expensive ($15/1K vs $0.30/1K) |
| Serper API | Google Custom Search | Official but limited (100 queries/day free tier) |
| pg_trgm | Elasticsearch | Overkill for this scale, adds infrastructure complexity |

**Installation:**
```bash
npm install serper-api
# pg_trgm enabled via Supabase SQL: CREATE EXTENSION IF NOT EXISTS pg_trgm;
```

## Architecture Patterns

### Recommended Project Structure
```
src/
├── lib/
│   └── brokers/
│       ├── types.ts           # Broker type definitions
│       ├── queries.ts         # Supabase queries for brokers
│       ├── search.ts          # Broker search (text + web discovery)
│       └── seed-data.ts       # Initial broker seed data
├── app/
│   └── (protected)/
│       └── brokers/
│           ├── page.tsx       # Broker list view
│           └── [id]/
│               └── page.tsx   # Individual broker details
└── components/
    └── brokers/
        ├── BrokerCard.tsx     # Display broker with opt-out info
        ├── BrokerSearch.tsx   # Search UI with filters
        └── BrokerList.tsx     # Paginated broker list
```

### Pattern 1: Broker Database Schema
**What:** Structured schema for broker metadata with removal process information
**When to use:** Storing all broker data
**Example:**
```sql
-- Source: Research synthesis from Privacy Rights Clearinghouse, state registries
CREATE TYPE opt_out_method AS ENUM (
  'web_form',      -- Online form submission
  'email',         -- Email request
  'phone',         -- Phone call required
  'mail',          -- Physical mail required
  'api',           -- California DROP API (2026+)
  'login_required' -- Must create account to opt out
);

CREATE TYPE broker_category AS ENUM (
  'people_search',    -- BeenVerified, Spokeo, WhitePages
  'marketing',        -- Acxiom, Epsilon
  'financial',        -- Credit bureaus
  'recruitment',      -- Employment data
  'risk_mitigation'   -- Insurance/background check
);

CREATE TABLE brokers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  domain TEXT NOT NULL UNIQUE,
  category broker_category NOT NULL,
  opt_out_method opt_out_method NOT NULL,
  opt_out_url TEXT,
  opt_out_email TEXT,
  opt_out_phone TEXT,
  required_info JSONB NOT NULL DEFAULT '[]',  -- ['name', 'email', 'address', 'phone', 'dob', 'ssn_last4', 'photo_id']
  verification_type TEXT,  -- 'email', 'phone', 'captcha', 'document'
  estimated_days INTEGER DEFAULT 30,
  difficulty TEXT CHECK (difficulty IN ('easy', 'medium', 'hard')),
  notes TEXT,
  is_active BOOLEAN DEFAULT TRUE,
  california_registered BOOLEAN DEFAULT FALSE,
  last_verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),

  -- Full-text search column
  fts tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('english', name), 'A') ||
    setweight(to_tsvector('english', coalesce(domain, '')), 'B') ||
    setweight(to_tsvector('english', coalesce(notes, '')), 'C')
  ) STORED
);

CREATE INDEX brokers_fts_idx ON brokers USING gin(fts);
CREATE INDEX brokers_name_trgm_idx ON brokers USING gin(name gin_trgm_ops);
CREATE INDEX brokers_category_idx ON brokers(category);
CREATE INDEX brokers_method_idx ON brokers(opt_out_method);
```

### Pattern 2: Broker Search with Fuzzy Matching
**What:** Combined full-text and trigram search for broker discovery
**When to use:** User searching for brokers
**Example:**
```typescript
// Source: Supabase full-text search docs
// lib/brokers/queries.ts

import { createBrowserClient } from '@supabase/ssr'

interface BrokerSearchParams {
  query?: string
  category?: string
  method?: string
  limit?: number
  offset?: number
}

export async function searchBrokers(
  supabase: ReturnType<typeof createBrowserClient>,
  params: BrokerSearchParams
) {
  let query = supabase
    .from('brokers')
    .select('*')
    .eq('is_active', true)

  if (params.query) {
    // Use websearch for natural language queries
    query = query.textSearch('fts', params.query, {
      type: 'websearch',
      config: 'english'
    })
  }

  if (params.category) {
    query = query.eq('category', params.category)
  }

  if (params.method) {
    query = query.eq('opt_out_method', params.method)
  }

  return query
    .order('name')
    .range(params.offset || 0, (params.offset || 0) + (params.limit || 20) - 1)
}

// Fuzzy search function via RPC (for typo-tolerant search)
export async function fuzzySearchBrokers(
  supabase: ReturnType<typeof createBrowserClient>,
  searchTerm: string
) {
  return supabase.rpc('search_brokers_fuzzy', {
    search_term: searchTerm,
    similarity_threshold: 0.3
  })
}
```

### Pattern 3: Web Search for Broker Discovery
**What:** Discover new data brokers via web search API
**When to use:** DISC-02 requirement - finding new brokers
**Example:**
```typescript
// lib/brokers/search.ts
// Source: Serper API documentation

interface SerperResult {
  organic: Array<{
    title: string
    link: string
    snippet: string
  }>
}

export async function discoverBrokers(userInfo: {
  firstName: string
  lastName: string
  city?: string
  state?: string
}): Promise<DiscoveredBroker[]> {
  const queries = [
    `"${userInfo.firstName} ${userInfo.lastName}" ${userInfo.city || ''} ${userInfo.state || ''} address phone`,
    `"${userInfo.firstName} ${userInfo.lastName}" people search`,
  ]

  const discovered: DiscoveredBroker[] = []

  for (const query of queries) {
    const response = await fetch('https://google.serper.dev/search', {
      method: 'POST',
      headers: {
        'X-API-KEY': process.env.SERPER_API_KEY!,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ q: query, num: 20 }),
    })

    const data: SerperResult = await response.json()

    for (const result of data.organic) {
      const domain = new URL(result.link).hostname.replace('www.', '')

      // Check if this looks like a people search result
      if (isPeopleSearchResult(result)) {
        discovered.push({
          domain,
          url: result.link,
          title: result.title,
          snippet: result.snippet,
          foundAt: new Date().toISOString(),
        })
      }
    }
  }

  return deduplicateByDomain(discovered)
}

function isPeopleSearchResult(result: { title: string; snippet: string }): boolean {
  const indicators = [
    'phone', 'address', 'email', 'age', 'relatives',
    'background', 'records', 'people search', 'find people',
    'public records', 'court records'
  ]
  const text = (result.title + ' ' + result.snippet).toLowerCase()
  return indicators.some(indicator => text.includes(indicator))
}
```

### Pattern 4: Seed Data Structure
**What:** Initial broker data from established sources
**When to use:** Seeding the database with 50-100 brokers
**Example:**
```typescript
// lib/brokers/seed-data.ts
// Source: Privacy Rights Clearinghouse, Big-Ass-Data-Broker-Opt-Out-List

export const seedBrokers: BrokerSeedData[] = [
  // People Search - High Priority (most common exposure)
  {
    name: 'Spokeo',
    domain: 'spokeo.com',
    category: 'people_search',
    opt_out_method: 'web_form',
    opt_out_url: 'https://www.spokeo.com/optout',
    required_info: ['name', 'email', 'profile_url'],
    verification_type: 'email',
    estimated_days: 3,
    difficulty: 'easy',
  },
  {
    name: 'WhitePages',
    domain: 'whitepages.com',
    category: 'people_search',
    opt_out_method: 'phone',
    opt_out_url: 'https://www.whitepages.com/suppression-requests',
    required_info: ['name', 'phone', 'profile_url'],
    verification_type: 'phone',
    estimated_days: 7,
    difficulty: 'medium',
    notes: 'Requires phone call to verify. Phone verification code provided.',
  },
  {
    name: 'BeenVerified',
    domain: 'beenverified.com',
    category: 'people_search',
    opt_out_method: 'web_form',
    opt_out_url: 'https://www.beenverified.com/app/optout/search',
    required_info: ['name', 'email', 'profile_url'],
    verification_type: 'email',
    estimated_days: 7,
    difficulty: 'easy',
  },
  // ... 50-100 more brokers
]
```

### Anti-Patterns to Avoid
- **Storing user PII in broker records:** Broker table stores broker info, not user data. User-specific removal tracking goes in a separate table.
- **Scraping broker sites directly:** Legal risks with Terms of Service. Use legitimate opt-out paths and search APIs.
- **Real-time web search on every page load:** Cache discovery results, use background jobs for periodic discovery.
- **Hardcoding broker URLs in code:** Store in database, URLs change frequently.

## Don't Hand-Roll

Problems that look simple but have existing solutions:

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Web search API | Direct Google scraping | Serper/SerpApi | Rate limiting, IP bans, legal issues |
| Fuzzy text matching | Custom string similarity | pg_trgm extension | PostgreSQL native, indexed, performant |
| Broker URL validation | Regex patterns | URL constructor + fetch HEAD | URLs change, need live validation |
| People search detection | Keyword matching | Established broker lists | 750+ brokers already catalogued |

**Key insight:** The data broker landscape is well-documented by privacy organizations. Start with established lists (Privacy Rights Clearinghouse has catalogued 750+ brokers) rather than discovering from scratch. Discovery is for finding user-specific exposure on known brokers, not cataloguing the entire industry.

## Common Pitfalls

### Pitfall 1: Stale Opt-Out URLs
**What goes wrong:** Broker changes their opt-out URL, requests fail silently.
**Why it happens:** Brokers frequently reorganize sites or add friction to opt-out.
**How to avoid:**
- Store `last_verified_at` timestamp per broker
- Implement periodic URL validation (HEAD request)
- Flag brokers with 404/redirect as needing review
**Warning signs:** High rate of opt-out failures for specific brokers

### Pitfall 2: Incomplete Required Fields
**What goes wrong:** User can't complete opt-out because app didn't collect required info.
**Why it happens:** Each broker requires different information (some need SSN last 4, photo ID, etc.).
**How to avoid:**
- Store `required_info` as array per broker
- Check user profile completeness before showing broker as actionable
- Show "additional info needed" state for brokers requiring uncollected data
**Warning signs:** Users stuck on opt-out flow unable to proceed

### Pitfall 3: Rate Limiting on Discovery
**What goes wrong:** Web search API quota exhausted, discovery stops working.
**Why it happens:** Searches executed too frequently or for too many users.
**How to avoid:**
- Cache discovery results per user (7-day TTL)
- Use background jobs for periodic re-discovery
- Implement circuit breaker for API failures
- Set up billing alerts
**Warning signs:** 429 errors from search API

### Pitfall 4: Duplicate Broker Entries
**What goes wrong:** Same broker appears multiple times with slight name variations.
**Why it happens:** Brokers operate under multiple names/domains (e.g., PeopleConnect owns BeenVerified, Intelius, etc.).
**How to avoid:**
- Use domain as unique constraint
- Track parent company relationships
- Implement fuzzy deduplication on insert
**Warning signs:** Broker list shows "BeenVerified" and "Been Verified" separately

### Pitfall 5: California DROP Assumption
**What goes wrong:** Assuming DROP solves everything for California users.
**Why it happens:** DROP only covers registered brokers, effective August 2026.
**How to avoid:**
- Track `california_registered` boolean per broker
- Don't rely solely on DROP for comprehensive removal
- Maintain individual opt-out paths as fallback
**Warning signs:** Users report data still appearing after DROP request

## Code Examples

Verified patterns from official sources:

### Supabase Full-Text Search with Trigram Fuzzy Matching
```sql
-- Source: Supabase full-text search docs
-- Enable extension (run once)
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Create fuzzy search function
CREATE OR REPLACE FUNCTION search_brokers_fuzzy(
  search_term TEXT,
  similarity_threshold FLOAT DEFAULT 0.3
)
RETURNS SETOF brokers AS $$
BEGIN
  RETURN QUERY
  SELECT *
  FROM brokers
  WHERE
    is_active = true
    AND (
      similarity(name, search_term) > similarity_threshold
      OR name ILIKE '%' || search_term || '%'
      OR domain ILIKE '%' || search_term || '%'
    )
  ORDER BY similarity(name, search_term) DESC
  LIMIT 20;
END;
$$ LANGUAGE plpgsql;
```

### TypeScript Types for Broker Data
```typescript
// lib/brokers/types.ts

export type OptOutMethod =
  | 'web_form'
  | 'email'
  | 'phone'
  | 'mail'
  | 'api'
  | 'login_required'

export type BrokerCategory =
  | 'people_search'
  | 'marketing'
  | 'financial'
  | 'recruitment'
  | 'risk_mitigation'

export type RequiredInfo =
  | 'name'
  | 'email'
  | 'address'
  | 'phone'
  | 'dob'
  | 'ssn_last4'
  | 'photo_id'
  | 'profile_url'

export interface Broker {
  id: string
  name: string
  domain: string
  category: BrokerCategory
  optOutMethod: OptOutMethod
  optOutUrl: string | null
  optOutEmail: string | null
  optOutPhone: string | null
  requiredInfo: RequiredInfo[]
  verificationType: 'email' | 'phone' | 'captcha' | 'document' | null
  estimatedDays: number
  difficulty: 'easy' | 'medium' | 'hard'
  notes: string | null
  isActive: boolean
  californiaRegistered: boolean
  lastVerifiedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface DiscoveredBroker {
  domain: string
  url: string
  title: string
  snippet: string
  foundAt: string
}

export interface BrokerSeedData {
  name: string
  domain: string
  category: BrokerCategory
  opt_out_method: OptOutMethod
  opt_out_url?: string
  opt_out_email?: string
  opt_out_phone?: string
  required_info: RequiredInfo[]
  verification_type?: string
  estimated_days?: number
  difficulty?: 'easy' | 'medium' | 'hard'
  notes?: string
  california_registered?: boolean
}
```

### Broker List Component Pattern
```typescript
// components/brokers/BrokerList.tsx
'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { createBrowserClient } from '@supabase/ssr'
import { BrokerCard } from './BrokerCard'
import { searchBrokers } from '@/lib/brokers/queries'

export function BrokerList() {
  const [category, setCategory] = useState<string>()
  const [method, setMethod] = useState<string>()
  const [search, setSearch] = useState('')

  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )

  const { data: brokers, isLoading } = useQuery({
    queryKey: ['brokers', category, method, search],
    queryFn: () => searchBrokers(supabase, {
      query: search || undefined,
      category,
      method,
      limit: 20,
    }),
    staleTime: 5 * 60 * 1000, // 5 minutes
  })

  // ... render logic
}
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Manual opt-out to each broker | California DROP (centralized) | Aug 2026 | One request reaches all CA-registered brokers |
| Paid removal services only | DIY + free resources | 2024+ | Privacy Rights, GitHub lists provide free guidance |
| Browser automation for opt-out | API-based submission | 2025-2026 | DROP API, fewer anti-bot measures |
| Individual state registries | Consolidated databases | 2025 | Privacy Rights catalogued 750+ brokers from 5 states |

**Deprecated/outdated:**
- Manual scraping for broker discovery: Legal risk, use search APIs instead
- Assuming brokers honor requests: Many require follow-up, track status
- One-time removal: Brokers re-collect data, periodic re-discovery needed

## Open Questions

Things that couldn't be fully resolved:

1. **Optimal Seed Broker Count**
   - What we know: Requirements say 50-100, Privacy Rights has 750+
   - What's unclear: Should we prioritize by user exposure or alphabetically?
   - Recommendation: Start with 50 highest-traffic people search sites (Spokeo, WhitePages, BeenVerified, etc.), expand based on discovery results

2. **DROP API Integration Timeline**
   - What we know: DROP opens Jan 2026, API in "Spring 2026", mandatory Aug 2026
   - What's unclear: Exact API spec not publicly documented yet
   - Recommendation: Build individual opt-out support first, add DROP API when spec available

3. **Broker Verification Freshness**
   - What we know: Opt-out URLs change frequently
   - What's unclear: How often to re-verify each broker?
   - Recommendation: Weekly HEAD request validation, flag failures for manual review

4. **Discovery vs. Database Balance**
   - What we know: DISC-02 requires web search discovery
   - What's unclear: Is discovery for finding user exposure or new brokers?
   - Recommendation: Interpret as finding user exposure on known brokers (are they listed?) rather than discovering new broker companies

## Sources

### Primary (HIGH confidence)
- Supabase Full Text Search Documentation - full-text search, pg_trgm extension
  - https://supabase.com/docs/guides/database/full-text-search
- California Privacy Protection Agency - DROP platform, data broker registry
  - https://cppa.ca.gov/data_brokers/
- Privacy Rights Clearinghouse Database - 750 broker catalogue
  - https://privacyrights.org/data-brokers

### Secondary (MEDIUM confidence)
- Serper API Documentation - SERP API pricing and usage
  - https://serper.dev/
- Big-Ass-Data-Broker-Opt-Out-List - community-maintained broker list
  - https://github.com/yaelwrites/Big-Ass-Data-Broker-Opt-Out-List
- Incogni Opt-Out Guides - 85+ broker processes documented
  - https://blog.incogni.com/opt-out-guides/

### Tertiary (LOW confidence)
- Security.org comparison of removal services - broker coverage claims
  - https://www.security.org/data-removal/best/
- CalMatters DROP coverage - Jan 2026 launch coverage
  - https://calmatters.org/economy/technology/2026/01/californians-block-personal-data/

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH - Supabase already in project, pg_trgm is standard Postgres
- Architecture: MEDIUM - Schema design is original synthesis, patterns are standard
- Pitfalls: MEDIUM - Based on commercial service patterns and community reports
- Broker data sources: HIGH - Privacy Rights Clearinghouse is authoritative
- DROP platform: MEDIUM - Regulations confirmed but API details pending

**Research date:** 2026-01-27
**Valid until:** 2026-02-27 (30 days - broker landscape changes slowly, but DROP details may emerge)
