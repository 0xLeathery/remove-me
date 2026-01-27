import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  Broker,
  BrokerRow,
  BrokerSearchResult,
  BrokerCategory,
  OptOutMethod,
  Difficulty,
} from './types'
import { brokerRowToBroker } from './types'

/**
 * Search parameters for broker queries
 */
export interface BrokerSearchParams {
  query?: string
  category?: BrokerCategory
  method?: OptOutMethod
  difficulty?: Difficulty
  californiaOnly?: boolean
  limit?: number
  offset?: number
}

/**
 * Search brokers with filters
 * Uses full-text search when query provided, otherwise returns filtered results
 */
export async function searchBrokers(
  supabase: SupabaseClient,
  params: BrokerSearchParams = {}
): Promise<{ data: Broker[]; count: number }> {
  const { query, category, method, difficulty, californiaOnly, limit = 20, offset = 0 } = params

  // Start building query
  let dbQuery = supabase
    .from('brokers')
    .select('*', { count: 'exact' })
    .eq('is_active', true)

  // Apply text search if query provided
  if (query && query.trim()) {
    // Use full-text search on the fts column
    dbQuery = dbQuery.textSearch('fts', query.trim(), {
      type: 'websearch',
      config: 'english',
    })
  }

  // Apply category filter
  if (category) {
    dbQuery = dbQuery.eq('category', category)
  }

  // Apply opt-out method filter
  if (method) {
    dbQuery = dbQuery.eq('opt_out_method', method)
  }

  // Apply difficulty filter
  if (difficulty) {
    dbQuery = dbQuery.eq('difficulty', difficulty)
  }

  // Apply California registered filter
  if (californiaOnly) {
    dbQuery = dbQuery.eq('california_registered', true)
  }

  // Order by name and apply pagination
  dbQuery = dbQuery.order('name').range(offset, offset + limit - 1)

  const { data, error, count } = await dbQuery

  if (error) {
    console.error('Error searching brokers:', error)
    return { data: [], count: 0 }
  }

  return {
    data: (data as BrokerRow[]).map(brokerRowToBroker),
    count: count ?? 0,
  }
}

/**
 * Fuzzy search brokers by name
 * Uses pg_trgm similarity matching for typo-tolerant search
 */
export async function fuzzySearchBrokers(
  supabase: SupabaseClient,
  searchTerm: string,
  similarityThreshold: number = 0.3
): Promise<BrokerSearchResult[]> {
  const { data, error } = await supabase.rpc('search_brokers_fuzzy', {
    search_term: searchTerm,
    similarity_threshold: similarityThreshold,
  })

  if (error) {
    console.error('Error in fuzzy search:', error)
    return []
  }

  // The RPC function returns rows with similarity_score
  return (data as (BrokerRow & { similarity_score: number })[]).map(row => ({
    ...brokerRowToBroker(row),
    similarityScore: row.similarity_score,
  }))
}

/**
 * Get a single broker by ID
 */
export async function getBrokerById(
  supabase: SupabaseClient,
  id: string
): Promise<Broker | null> {
  const { data, error } = await supabase
    .from('brokers')
    .select('*')
    .eq('id', id)
    .single()

  if (error) {
    if (error.code === 'PGRST116') {
      // No rows returned
      return null
    }
    console.error('Error getting broker by ID:', error)
    return null
  }

  return brokerRowToBroker(data as BrokerRow)
}

/**
 * Get a single broker by domain
 * Useful for checking if a discovered broker already exists
 */
export async function getBrokerByDomain(
  supabase: SupabaseClient,
  domain: string
): Promise<Broker | null> {
  const { data, error } = await supabase
    .from('brokers')
    .select('*')
    .eq('domain', domain.toLowerCase())
    .single()

  if (error) {
    if (error.code === 'PGRST116') {
      // No rows returned
      return null
    }
    console.error('Error getting broker by domain:', error)
    return null
  }

  return brokerRowToBroker(data as BrokerRow)
}

/**
 * Get all active brokers (no filters)
 * For initial page load before user applies filters
 */
export async function getAllBrokers(
  supabase: SupabaseClient,
  limit: number = 100
): Promise<Broker[]> {
  const { data, error } = await supabase
    .from('brokers')
    .select('*')
    .eq('is_active', true)
    .order('name')
    .limit(limit)

  if (error) {
    console.error('Error getting all brokers:', error)
    return []
  }

  return (data as BrokerRow[]).map(brokerRowToBroker)
}

/**
 * Get total count of active brokers
 * For UI display of total available brokers
 */
export async function getBrokerCount(
  supabase: SupabaseClient
): Promise<number> {
  const { count, error } = await supabase
    .from('brokers')
    .select('*', { count: 'exact', head: true })
    .eq('is_active', true)

  if (error) {
    console.error('Error getting broker count:', error)
    return 0
  }

  return count ?? 0
}

/**
 * Get brokers by multiple IDs
 * Useful for bulk operations
 */
export async function getBrokersByIds(
  supabase: SupabaseClient,
  ids: string[]
): Promise<Broker[]> {
  if (ids.length === 0) return []

  const { data, error } = await supabase
    .from('brokers')
    .select('*')
    .in('id', ids)
    .eq('is_active', true)

  if (error) {
    console.error('Error getting brokers by IDs:', error)
    return []
  }

  return (data as BrokerRow[]).map(brokerRowToBroker)
}

/**
 * Get brokers by category with pagination
 */
export async function getBrokersByCategory(
  supabase: SupabaseClient,
  category: BrokerCategory,
  limit: number = 20,
  offset: number = 0
): Promise<{ data: Broker[]; count: number }> {
  const { data, error, count } = await supabase
    .from('brokers')
    .select('*', { count: 'exact' })
    .eq('category', category)
    .eq('is_active', true)
    .order('name')
    .range(offset, offset + limit - 1)

  if (error) {
    console.error('Error getting brokers by category:', error)
    return { data: [], count: 0 }
  }

  return {
    data: (data as BrokerRow[]).map(brokerRowToBroker),
    count: count ?? 0,
  }
}
