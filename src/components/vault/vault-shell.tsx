/** Centred page frame shared by the setup and unlock screens. */
export function VaultShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="container mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-16">
      <p className="mb-6 text-xl font-semibold">remove-me</p>
      {children}
    </main>
  )
}
