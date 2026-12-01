import Link from 'next/link'
import { BrokerList } from '@/components/brokers/BrokerList'
import { getSeedBrokers } from '@/lib/brokers/from-seed'

export const metadata = {
  title: 'Data Brokers | remove-me',
  description: 'Browse known data brokers and their opt-out processes',
}

export default function BrokersPage() {
  const brokers = getSeedBrokers()

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b">
        <div className="container mx-auto px-4 py-4">
          <Link href="/" className="text-xl font-semibold">remove-me</Link>
        </div>
      </header>

      <main className="container mx-auto px-4 py-8">
        <div className="mb-8">
          <h2 className="text-2xl font-bold tracking-tight">Data Brokers</h2>
          <p className="text-muted-foreground mt-1">
            The original list of US people-search sites. These entries have not been
            verified and nothing can be sent to them yet. A verified, per-country
            registry is planned.
          </p>
        </div>

        <BrokerList brokers={brokers} />
      </main>
    </div>
  )
}
