'use client'

import { useState, useCallback } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Database } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { searchBrokers } from '@/lib/brokers/queries'
import { BrokerCard } from './BrokerCard'
import { BrokerSearch } from './BrokerSearch'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import type { BrokerCategory, OptOutMethod } from '@/lib/brokers/types'

const PAGE_SIZE = 12

/**
 * BrokerList displays a searchable, filterable grid of data brokers.
 * Uses React Query for data fetching with caching.
 */
export function BrokerList() {
  // Filter state
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState<BrokerCategory | undefined>()
  const [method, setMethod] = useState<OptOutMethod | undefined>()
  const [page, setPage] = useState(0)

  // Create Supabase client (memoized within the hook)
  const supabase = createClient()

  // Fetch brokers with filters
  const { data, isLoading, error } = useQuery({
    queryKey: ['brokers', search, category, method, page],
    queryFn: async () => {
      return searchBrokers(supabase, {
        query: search || undefined,
        category,
        method,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      })
    },
    staleTime: 5 * 60 * 1000, // 5 minutes
  })

  // Handlers with useCallback to prevent rerenders
  const handleSearchChange = useCallback((value: string) => {
    setSearch(value)
    setPage(0) // Reset to first page on search
  }, [])

  const handleCategoryChange = useCallback((value: BrokerCategory | undefined) => {
    setCategory(value)
    setPage(0) // Reset to first page on filter
  }, [])

  const handleMethodChange = useCallback((value: OptOutMethod | undefined) => {
    setMethod(value)
    setPage(0) // Reset to first page on filter
  }, [])

  const handlePrevPage = useCallback(() => {
    setPage((p) => Math.max(0, p - 1))
  }, [])

  const handleNextPage = useCallback(() => {
    setPage((p) => p + 1)
  }, [])

  // Calculate pagination info
  const brokers = data?.data ?? []
  const totalCount = data?.count ?? 0
  const totalPages = Math.ceil(totalCount / PAGE_SIZE)
  const hasNextPage = page < totalPages - 1
  const hasPrevPage = page > 0
  const startIndex = page * PAGE_SIZE + 1
  const endIndex = Math.min((page + 1) * PAGE_SIZE, totalCount)

  return (
    <div className="space-y-6">
      {/* Search and filters */}
      <BrokerSearch
        onSearchChange={handleSearchChange}
        onCategoryChange={handleCategoryChange}
        onMethodChange={handleMethodChange}
        category={category}
        method={method}
        search={search}
      />

      {/* Results count */}
      <div className="flex items-center justify-between text-sm text-muted-foreground">
        <span>
          {isLoading
            ? 'Loading brokers...'
            : totalCount === 0
              ? 'No brokers found'
              : `Showing ${startIndex}-${endIndex} of ${totalCount} brokers`}
        </span>
      </div>

      {/* Error state */}
      {error && (
        <div className="text-center py-8">
          <p className="text-destructive">Failed to load brokers. Please try again.</p>
        </div>
      )}

      {/* Loading state */}
      {isLoading && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: PAGE_SIZE }).map((_, i) => (
            <div key={i} className="space-y-3">
              <Skeleton className="h-[200px] w-full rounded-xl" />
            </div>
          ))}
        </div>
      )}

      {/* Empty state */}
      {!isLoading && !error && brokers.length === 0 && (
        <div className="text-center py-12">
          <Database className="h-12 w-12 mx-auto text-muted-foreground/50 mb-4" />
          <p className="text-muted-foreground">
            {search || category || method
              ? 'No brokers found matching your search. Try adjusting your filters.'
              : 'No brokers available.'}
          </p>
        </div>
      )}

      {/* Broker grid */}
      {!isLoading && !error && brokers.length > 0 && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {brokers.map((broker) => (
            <BrokerCard key={broker.id} broker={broker} />
          ))}
        </div>
      )}

      {/* Pagination */}
      {!isLoading && totalCount > PAGE_SIZE && (
        <div className="flex items-center justify-center gap-4 pt-4">
          <Button
            variant="outline"
            size="sm"
            onClick={handlePrevPage}
            disabled={!hasPrevPage}
          >
            <ChevronLeft className="h-4 w-4 mr-1" />
            Previous
          </Button>
          <span className="text-sm text-muted-foreground">
            Page {page + 1} of {totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={handleNextPage}
            disabled={!hasNextPage}
          >
            Next
            <ChevronRight className="h-4 w-4 ml-1" />
          </Button>
        </div>
      )}
    </div>
  )
}
