'use client'

import { ExternalLink, Clock, AlertCircle } from 'lucide-react'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import type { Broker, BrokerCategory, OptOutMethod, Difficulty, RequiredInfo } from '@/lib/brokers/types'

/**
 * Color mappings for category badges
 */
const categoryColors: Record<BrokerCategory, 'destructive' | 'info' | 'success' | 'purple' | 'warning'> = {
  people_search: 'destructive',
  marketing: 'info',
  financial: 'success',
  recruitment: 'purple',
  risk_mitigation: 'warning',
}

/**
 * Human-readable category labels
 */
const categoryLabels: Record<BrokerCategory, string> = {
  people_search: 'People Search',
  marketing: 'Marketing',
  financial: 'Financial',
  recruitment: 'Recruitment',
  risk_mitigation: 'Risk Mitigation',
}

/**
 * Color mappings for opt-out method badges
 */
const methodColors: Record<OptOutMethod, 'success' | 'info' | 'warning' | 'orange' | 'purple' | 'destructive'> = {
  web_form: 'success',
  email: 'info',
  phone: 'warning',
  mail: 'orange',
  api: 'purple',
  login_required: 'destructive',
}

/**
 * Human-readable method labels
 */
const methodLabels: Record<OptOutMethod, string> = {
  web_form: 'Web Form',
  email: 'Email',
  phone: 'Phone',
  mail: 'Mail',
  api: 'API',
  login_required: 'Login Required',
}

/**
 * Color mappings for difficulty badges
 */
const difficultyColors: Record<Difficulty, 'success' | 'warning' | 'destructive'> = {
  easy: 'success',
  medium: 'warning',
  hard: 'destructive',
}

/**
 * Human-readable required info labels
 */
const requiredInfoLabels: Record<RequiredInfo, string> = {
  name: 'Name',
  email: 'Email',
  address: 'Address',
  phone: 'Phone',
  dob: 'Date of Birth',
  ssn_last4: 'SSN (last 4)',
  photo_id: 'Photo ID',
  profile_url: 'Profile URL',
}

interface BrokerCardProps {
  broker: Broker
  onClick?: () => void
}

/**
 * BrokerCard displays a single data broker with all relevant opt-out information.
 * Shows category, method, difficulty, estimated days, and required info.
 */
export function BrokerCard({ broker, onClick }: BrokerCardProps) {
  return (
    <Card
      className={`transition-shadow hover:shadow-md ${onClick ? 'cursor-pointer' : ''}`}
      onClick={onClick}
    >
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <CardTitle className="text-lg truncate">{broker.name}</CardTitle>
            <CardDescription className="flex items-center gap-1 mt-1">
              <a
                href={`https://${broker.domain}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="text-sm text-muted-foreground hover:text-primary hover:underline flex items-center gap-1"
              >
                {broker.domain}
                <ExternalLink className="h-3 w-3" />
              </a>
            </CardDescription>
          </div>
          <Badge variant={categoryColors[broker.category]}>
            {categoryLabels[broker.category]}
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* Opt-out info row */}
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={methodColors[broker.optOutMethod]}>
            {methodLabels[broker.optOutMethod]}
          </Badge>
          <Badge variant={difficultyColors[broker.difficulty]}>
            {broker.difficulty.charAt(0).toUpperCase() + broker.difficulty.slice(1)}
          </Badge>
          <div className="flex items-center gap-1 text-sm text-muted-foreground">
            <Clock className="h-3.5 w-3.5" />
            <span>{broker.estimatedDays} days</span>
          </div>
        </div>

        {/* Required info */}
        <div>
          <p className="text-xs text-muted-foreground mb-1.5">Required info:</p>
          <div className="flex flex-wrap gap-1">
            {broker.requiredInfo.map((info) => (
              <Badge key={info} variant="outline" className="text-xs">
                {requiredInfoLabels[info]}
              </Badge>
            ))}
          </div>
        </div>

        {/* Notes if present */}
        {broker.notes && (
          <div className="flex items-start gap-2 text-xs text-muted-foreground bg-muted/50 rounded-md p-2">
            <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
            <span>{broker.notes}</span>
          </div>
        )}

        {/* California registered indicator */}
        {broker.californiaRegistered && (
          <Badge variant="secondary" className="text-xs">
            CA Registered
          </Badge>
        )}
      </CardContent>
    </Card>
  )
}
