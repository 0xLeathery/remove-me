'use client'

import { LogOut } from 'lucide-react'
import { Button } from '@/components/ui/button'

/**
 * Logout button component.
 * Uses native form to POST to logout route (avoids client-side JS complexity).
 */
export function LogoutButton() {
  return (
    <form action="/auth/logout" method="POST">
      <Button type="submit" variant="outline" size="sm">
        <LogOut className="h-4 w-4 mr-2" />
        Log out
      </Button>
    </form>
  )
}
