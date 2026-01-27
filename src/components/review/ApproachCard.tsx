'use client';

import { useState } from 'react';
import { ChevronDown, ChevronUp, ExternalLink, Check, X, SkipForward } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { StatusBadge } from './StatusBadge';
import type { RemovalApproach, RemovalMethod } from '@/lib/ai/types';
import type { Broker } from '@/lib/brokers/types';

/**
 * Color mappings for removal method badges.
 */
const methodColors: Record<RemovalMethod, 'success' | 'info' | 'purple' | 'warning' | 'orange'> = {
  web_form: 'success',
  email: 'info',
  document_upload: 'purple',
  phone: 'warning',
  mail: 'orange',
};

/**
 * Human-readable method labels.
 */
const methodLabels: Record<RemovalMethod, string> = {
  web_form: 'Web Form',
  email: 'Email',
  document_upload: 'Document Upload',
  phone: 'Phone',
  mail: 'Mail',
};

interface ApproachCardProps {
  approach: RemovalApproach;
  broker: Broker;
  onApprove: () => void;
  onSkip: () => void;
  onReject: () => void;
  isApproving?: boolean;
  isSkipping?: boolean;
  isRejecting?: boolean;
}

/**
 * ApproachCard displays a single removal approach with expand/collapse details.
 * Shows summary info and provides one-click approve/skip actions.
 * Reject is available in expanded view (requires deliberate action).
 */
export function ApproachCard({
  approach,
  broker,
  onApprove,
  onSkip,
  onReject,
  isApproving,
  isSkipping,
  isRejecting,
}: ApproachCardProps) {
  const [isOpen, setIsOpen] = useState(false);
  const confidencePercent = Math.round(approach.confidence * 100);
  const fieldCount = approach.fieldMappings.length;
  const isLoading = isApproving || isSkipping || isRejecting;

  return (
    <Card>
      <Collapsible open={isOpen} onOpenChange={setIsOpen}>
        <CardHeader className="pb-2">
          <div className="flex items-start justify-between">
            <div className="flex-1">
              <CardTitle className="text-lg">{broker.name}</CardTitle>
              <p className="text-sm text-muted-foreground">{broker.domain}</p>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium">{confidencePercent}%</span>
              <StatusBadge status={approach.status} />
            </div>
          </div>

          {/* Summary badges */}
          <div className="flex gap-2 mt-2">
            <Badge variant={methodColors[approach.removalMethod]}>
              {methodLabels[approach.removalMethod]}
            </Badge>
            <Badge variant="outline">{fieldCount} field{fieldCount !== 1 ? 's' : ''}</Badge>
          </div>
        </CardHeader>

        <CardContent>
          {/* Action buttons - always visible */}
          <div className="flex gap-2 mb-3">
            <Button
              size="sm"
              onClick={onApprove}
              disabled={isLoading}
              className="flex-1"
            >
              <Check className="h-4 w-4 mr-1" />
              {isApproving ? 'Approving...' : 'Approve'}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={onSkip}
              disabled={isLoading}
            >
              <SkipForward className="h-4 w-4 mr-1" />
              {isSkipping ? 'Skipping...' : 'Skip'}
            </Button>
            <CollapsibleTrigger asChild>
              <Button size="sm" variant="ghost">
                {isOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </Button>
            </CollapsibleTrigger>
          </div>

          {/* Expanded details */}
          <CollapsibleContent className="space-y-4">
            {/* Field mappings */}
            <div>
              <h4 className="text-sm font-medium mb-2">Field Mappings</h4>
              <div className="space-y-1">
                {approach.fieldMappings.map((field, i) => (
                  <div key={i} className="text-sm flex justify-between">
                    <span className="text-muted-foreground">{field.label || field.htmlName}</span>
                    <span>{field.profileField || 'unmapped'}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Submit action */}
            <div>
              <h4 className="text-sm font-medium mb-1">Submit Action</h4>
              <p className="text-sm text-muted-foreground">
                {approach.submitAction.type.replace(/_/g, ' ')}
                {approach.submitAction.selector && ` (${approach.submitAction.selector})`}
              </p>
            </div>

            {/* Notes */}
            {approach.notes && (
              <div>
                <h4 className="text-sm font-medium mb-1">AI Notes</h4>
                <p className="text-sm text-muted-foreground">{approach.notes}</p>
              </div>
            )}

            {/* Broker link */}
            {broker.optOutUrl && (
              <a
                href={broker.optOutUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center text-sm text-primary hover:underline"
              >
                View removal page <ExternalLink className="h-3 w-3 ml-1" />
              </a>
            )}

            {/* Reject button (more hidden in expanded view) */}
            <Button
              size="sm"
              variant="destructive"
              onClick={onReject}
              disabled={isLoading}
              className="w-full"
            >
              <X className="h-4 w-4 mr-1" />
              {isRejecting ? 'Rejecting...' : 'Reject'}
            </Button>
          </CollapsibleContent>
        </CardContent>
      </Collapsible>
    </Card>
  );
}
