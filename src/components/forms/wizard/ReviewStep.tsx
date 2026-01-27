'use client'

import { useWizardStore } from '@/stores/wizard-store'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

interface ReviewStepProps {
  userId: string
}

export function ReviewStep({ userId }: ReviewStepProps) {
  const { setStep } = useWizardStore()

  return (
    <Card>
      <CardHeader>
        <CardTitle>Review & Save</CardTitle>
        <CardDescription>
          Review your information before saving.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <p className="text-muted-foreground">Coming in Task 3... (userId: {userId})</p>
        <div className="flex justify-between pt-4">
          <Button variant="outline" onClick={() => setStep(4)}>
            Back
          </Button>
          <Button disabled>Save Profile</Button>
        </div>
      </CardContent>
    </Card>
  )
}
