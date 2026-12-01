'use client'

import { useState, useCallback, useMemo } from 'react'
import { ChevronLeft, ChevronRight, Database } from 'lucide-react'
import { BrokerCard } from './BrokerCard'
import { BrokerSearch } from './BrokerSearch'
import { Button } from '@/components/ui/button'
import type { Broker, BrokerCategory, OptOutMethod } from '@/lib/brokers/types'

const PAGE_SIZE = 12

interface BrokerListProps {
  brokers: Broker[]
}

/**
 * BrokerList displays a searchable, filterable grid of data brokers.
 * The full list is passed in by the server and filtered in memory.
 */
export function BrokerList({ brokers: allBrokers }: BrokerListProps) {
  // Filter state
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState<BrokerCategory | undefined>()
  const [method, setMethod] = useState<OptOutMethod | undefined>()
  const [page, setPage] = useState(0)

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return allBrokers.filter(
      (broker) =>
        (!needle ||
          broker.name.toLowerCase().includes(needle) ||
          broker.domain.toLowerCase().includes(needle)) &&
        (!category || broker.category === category) &&
        (!method || broker.optOutMethod === method)
    )
  }, [allBrokers, search, category, method])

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
  const brokers = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)
  const totalCount = filtered.length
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
          {totalCount === 0
            ? 'No brokers found'
            : `Showing ${startIndex}-${endIndex} of ${totalCount} brokers`}
        </span>
      </div>

      {/* Empty state */}
      {brokers.length === 0 && (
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
      {brokers.length > 0 && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {brokers.map((broker) => (
            <BrokerCard key={broker.id} broker={broker} />
          ))}
        </div>
      )}

      {/* Pagination */}
      {totalCount > PAGE_SIZE && (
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
