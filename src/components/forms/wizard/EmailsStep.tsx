'use client'

import { useWizardStore } from '@/stores/wizard-store'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

export function EmailsStep() {
  const { setStep } = useWizardStore()

  return (
    <Card>
      <CardHeader>
        <CardTitle>Email Addresses</CardTitle>
        <CardDescription>
          Add your email addresses (up to 3).
        </CardDescription>
      </CardHeader>
      <CardContent>
        <p className="text-muted-foreground">Coming in Task 2...</p>
        <div className="flex justify-between pt-4">
          <Button variant="outline" onClick={() => setStep(3)}>
            Back
          </Button>
          <Button onClick={() => setStep(5)}>Next</Button>
        </div>
      </CardContent>
    </Card>
  )
}
