'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DocumentUpload } from '@/components/documents/DocumentUpload'
import { DocumentList } from '@/components/documents/DocumentList'
import { LogoutButton } from '@/components/profile/LogoutButton'

export default function DocumentsPage() {
  // Use a counter to trigger document list refresh after upload
  const [refreshTrigger, setRefreshTrigger] = useState(0)

  const handleUploadComplete = () => {
    setRefreshTrigger((prev) => prev + 1)
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b">
        <div className="container mx-auto px-4 py-4 flex items-center justify-between">
          <h1 className="text-xl font-semibold">DataBrokerRemover</h1>
          <LogoutButton />
        </div>
      </header>

      <main className="container mx-auto px-4 py-8">
        <div className="mx-auto max-w-2xl">
          <div className="mb-6">
            <Link href="/profile">
              <Button variant="ghost" size="sm" className="mb-2">
                <ArrowLeft className="h-4 w-4 mr-2" />
                Back to Profile
              </Button>
            </Link>
            <h2 className="text-2xl font-bold tracking-tight">Identity Documents</h2>
            <p className="text-muted-foreground">
              Upload identity documents that some data brokers require for verification
            </p>
          </div>

          <div className="space-y-6">
            <DocumentUpload onUploadComplete={handleUploadComplete} />
            <DocumentList refreshTrigger={refreshTrigger} />
          </div>

          <div className="mt-8 p-4 bg-muted rounded-lg">
            <h3 className="font-medium mb-2">About Document Security</h3>
            <ul className="text-sm text-muted-foreground space-y-1">
              <li>- All documents are encrypted before leaving your browser</li>
              <li>- Documents are stored in encrypted form - we cannot read them</li>
              <li>- Only you have the key to decrypt your documents</li>
              <li>- Documents can be deleted at any time</li>
            </ul>
          </div>
        </div>
      </main>
    </div>
  )
}
