'use client'

import { Pencil, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardAction,
} from '@/components/ui/card'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { useState } from 'react'

interface ProfileCardProps {
  title: string
  children: React.ReactNode
  onSave?: () => Promise<void>
  isEditing: boolean
  onEdit: () => void
  onCancel: () => void
  isSaving?: boolean
}

/**
 * Base card component for profile sections with edit mode toggle.
 * Shows pencil icon button to enter edit mode, and Save/Cancel buttons when editing.
 */
export function ProfileCard({
  title,
  children,
  onSave,
  isEditing,
  onEdit,
  onCancel,
  isSaving = false,
}: ProfileCardProps) {
  const [showConfirmDialog, setShowConfirmDialog] = useState(false)

  const handleSaveClick = () => {
    setShowConfirmDialog(true)
  }

  const handleConfirmSave = async () => {
    setShowConfirmDialog(false)
    if (onSave) {
      await onSave()
    }
  }

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>{title}</CardTitle>
          {!isEditing && (
            <CardAction>
              <Button
                variant="ghost"
                size="icon"
                onClick={onEdit}
                aria-label={`Edit ${title.toLowerCase()}`}
              >
                <Pencil className="h-4 w-4" />
              </Button>
            </CardAction>
          )}
        </CardHeader>
        <CardContent>
          {children}
          {isEditing && (
            <div className="flex gap-2 mt-4 pt-4 border-t">
              <Button
                onClick={handleSaveClick}
                disabled={isSaving}
              >
                {isSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Save
              </Button>
              <Button
                variant="outline"
                onClick={onCancel}
                disabled={isSaving}
              >
                Cancel
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <AlertDialog open={showConfirmDialog} onOpenChange={setShowConfirmDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Save changes?</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to save these changes to your {title.toLowerCase()}?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmSave}>
              Confirm
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
