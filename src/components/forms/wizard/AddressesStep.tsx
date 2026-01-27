'use client'

import { useWizardStore } from '@/stores/wizard-store'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

export function AddressesStep() {
  const { setStep } = useWizardStore()

  return (
    <Card>
      <CardHeader>
        <CardTitle>Addresses</CardTitle>
        <CardDescription>
          Add your current and previous addresses (up to 5).
        </CardDescription>
      </CardHeader>
      <CardContent>
        <p className="text-muted-foreground">Coming in Task 2...</p>
        <div className="flex justify-between pt-4">
          <Button variant="outline" onClick={() => setStep(1)}>
            Back
          </Button>
          <Button onClick={() => setStep(3)}>Next</Button>
        </div>
      </CardContent>
    </Card>
  )
}
