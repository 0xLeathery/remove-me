'use client'

import { useCallback, useState, useEffect } from 'react'
import { Search } from 'lucide-react'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import type { BrokerCategory, OptOutMethod } from '@/lib/brokers/types'

interface BrokerSearchProps {
  onSearchChange: (search: string) => void
  onCategoryChange: (category: BrokerCategory | undefined) => void
  onMethodChange: (method: OptOutMethod | undefined) => void
  category: BrokerCategory | undefined
  method: OptOutMethod | undefined
  search: string
}

/**
 * Category options for dropdown
 */
const CATEGORY_OPTIONS: { value: BrokerCategory | 'all'; label: string }[] = [
  { value: 'all', label: 'All Categories' },
  { value: 'people_search', label: 'People Search' },
  { value: 'marketing', label: 'Marketing' },
  { value: 'financial', label: 'Financial' },
  { value: 'recruitment', label: 'Recruitment' },
  { value: 'risk_mitigation', label: 'Risk Mitigation' },
]

/**
 * Opt-out method options for dropdown
 */
const METHOD_OPTIONS: { value: OptOutMethod | 'all'; label: string }[] = [
  { value: 'all', label: 'All Methods' },
  { value: 'web_form', label: 'Web Form' },
  { value: 'email', label: 'Email' },
  { value: 'phone', label: 'Phone' },
  { value: 'mail', label: 'Mail' },
  { value: 'api', label: 'API' },
  { value: 'login_required', label: 'Login Required' },
]

/**
 * BrokerSearch provides search input and filter dropdowns for the broker list.
 * Includes debounced text search and category/method filters.
 */
export function BrokerSearch({
  onSearchChange,
  onCategoryChange,
  onMethodChange,
  category,
  method,
  search,
}: BrokerSearchProps) {
  // Local state for debouncing search input
  const [localSearch, setLocalSearch] = useState(search)

  // Debounce search input by 300ms
  useEffect(() => {
    const timer = setTimeout(() => {
      onSearchChange(localSearch)
    }, 300)

    return () => clearTimeout(timer)
  }, [localSearch, onSearchChange])

  // Handle category selection
  const handleCategoryChange = useCallback(
    (value: string) => {
      onCategoryChange(value === 'all' ? undefined : (value as BrokerCategory))
    },
    [onCategoryChange]
  )

  // Handle method selection
  const handleMethodChange = useCallback(
    (value: string) => {
      onMethodChange(value === 'all' ? undefined : (value as OptOutMethod))
    },
    [onMethodChange]
  )

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
      {/* Search input */}
      <div className="relative flex-1">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="text"
          placeholder="Search brokers..."
          value={localSearch}
          onChange={(e) => setLocalSearch(e.target.value)}
          className="pl-9"
        />
      </div>

      {/* Category filter */}
      <Select
        value={category ?? 'all'}
        onValueChange={handleCategoryChange}
      >
        <SelectTrigger className="w-full sm:w-[180px]">
          <SelectValue placeholder="Category" />
        </SelectTrigger>
        <SelectContent>
          {CATEGORY_OPTIONS.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {/* Opt-out method filter */}
      <Select
        value={method ?? 'all'}
        onValueChange={handleMethodChange}
      >
        <SelectTrigger className="w-full sm:w-[180px]">
          <SelectValue placeholder="Opt-out Method" />
        </SelectTrigger>
        <SelectContent>
          {METHOD_OPTIONS.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
