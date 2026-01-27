'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import type { DiscoveredBroker } from '@/lib/brokers/types'

/**
 * DiscoverButton - A self-contained component for discovering new data brokers.
 *
 * Features:
 * - Button to trigger discovery search
 * - Loading state with spinner
 * - Results display in expandable section
 * - Error handling with retry option
 * - Empty state when no new brokers found
 */
export function DiscoverButton() {
  const [isLoading, setIsLoading] = useState(false)
  const [discoveredBrokers, setDiscoveredBrokers] = useState<DiscoveredBroker[]>([])
  const [error, setError] = useState<string | null>(null)
  const [isOpen, setIsOpen] = useState(false)
  const [hasSearched, setHasSearched] = useState(false)

  async function handleDiscover() {
    setIsLoading(true)
    setError(null)
    setHasSearched(true)

    try {
      const res = await fetch('/api/brokers/discover', { method: 'POST' })
      const data = await res.json()

      if (data.error) {
        setError(data.error)
        setDiscoveredBrokers([])
      } else {
        setDiscoveredBrokers(data.brokers)
        setIsOpen(true)
      }
    } catch {
      setError('Discovery failed. Please try again.')
      setDiscoveredBrokers([])
    } finally {
      setIsLoading(false)
    }
  }

  function handleClose() {
    setIsOpen(false)
  }

  function formatDate(isoString: string): string {
    return new Date(isoString).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
  }

  return (
    <div className="space-y-4">
      {/* Discovery Button */}
      <Button
        onClick={handleDiscover}
        disabled={isLoading}
        variant="default"
        size="default"
      >
        {isLoading ? (
          <>
            <svg
              className="animate-spin size-4"
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
            >
              <circle
                className="opacity-25"
                cx="12"
                cy="12"
                r="10"
                stroke="currentColor"
                strokeWidth="4"
              />
              <path
                className="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
              />
            </svg>
            <span>Searching for your data...</span>
          </>
        ) : (
          <>
            <svg
              className="size-4"
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              strokeWidth={1.5}
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z"
              />
            </svg>
            <span>Discover New Brokers</span>
          </>
        )}
      </Button>

      {/* Error State */}
      {error && (
        <Card className="border-destructive">
          <CardContent className="pt-6">
            <div className="flex items-center justify-between gap-4">
              <p className="text-sm text-destructive">{error}</p>
              <Button
                variant="outline"
                size="sm"
                onClick={handleDiscover}
                disabled={isLoading}
              >
                Retry
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Results Section */}
      {isOpen && discoveredBrokers.length > 0 && (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle>Discovered Brokers</CardTitle>
                <CardDescription>
                  Found {discoveredBrokers.length} potential data broker
                  {discoveredBrokers.length === 1 ? '' : 's'} with your information
                </CardDescription>
              </div>
              <Button variant="ghost" size="sm" onClick={handleClose}>
                Close
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {discoveredBrokers.map((broker, index) => (
                <div
                  key={`${broker.domain}-${index}`}
                  className="flex flex-col gap-2 p-4 rounded-lg border bg-muted/30"
                >
                  <div className="flex items-start justify-between gap-4 flex-wrap">
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary">{broker.domain}</Badge>
                      <span className="text-xs text-muted-foreground">
                        Found: {formatDate(broker.foundAt)}
                      </span>
                    </div>
                    <a
                      href={broker.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sm text-primary hover:underline inline-flex items-center gap-1"
                    >
                      View
                      <svg
                        className="size-3"
                        xmlns="http://www.w3.org/2000/svg"
                        fill="none"
                        viewBox="0 0 24 24"
                        strokeWidth={1.5}
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M13.5 6H5.25A2.25 2.25 0 0 0 3 8.25v10.5A2.25 2.25 0 0 0 5.25 21h10.5A2.25 2.25 0 0 0 18 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25"
                        />
                      </svg>
                    </a>
                  </div>
                  <h4 className="font-medium text-sm">{broker.title}</h4>
                  <p className="text-sm text-muted-foreground line-clamp-2">
                    {broker.snippet}
                  </p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Empty State */}
      {hasSearched && !isLoading && !error && discoveredBrokers.length === 0 && (
        <Card>
          <CardContent className="pt-6">
            <div className="text-center py-4">
              <svg
                className="size-12 mx-auto text-muted-foreground/50 mb-3"
                xmlns="http://www.w3.org/2000/svg"
                fill="none"
                viewBox="0 0 24 24"
                strokeWidth={1}
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"
                />
              </svg>
              <p className="text-muted-foreground">
                No new brokers found with your information
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                This is good news! Your data may not be widely exposed.
              </p>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
