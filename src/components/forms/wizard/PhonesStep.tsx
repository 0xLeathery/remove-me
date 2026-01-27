'use client'

import { useWizardStore } from '@/stores/wizard-store'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

export function PhonesStep() {
  const { setStep } = useWizardStore()

  return (
    <Card>
      <CardHeader>
        <CardTitle>Phone Numbers</CardTitle>
        <CardDescription>
          Add your phone numbers (up to 3).
        </CardDescription>
      </CardHeader>
      <CardContent>
        <p className="text-muted-foreground">Coming in Task 2...</p>
        <div className="flex justify-between pt-4">
          <Button variant="outline" onClick={() => setStep(2)}>
            Back
          </Button>
          <Button onClick={() => setStep(4)}>Next</Button>
        </div>
      </CardContent>
    </Card>
  )
}
