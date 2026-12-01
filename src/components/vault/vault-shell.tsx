import { FreshDocument } from './fresh-document'

/**
 * Centred page frame shared by the setup and unlock screens. Both are shown
 * while the vault is closed, so the frame also clears out anything the tab
 * still holds from an unlocked session (see `FreshDocument`).
 */
export function VaultShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="container mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-16">
      <FreshDocument />
      <p className="mb-6 text-xl font-semibold">remove-me</p>
      {children}
    </main>
  )
}
