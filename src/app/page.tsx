import Link from "next/link";

const sections = [
  {
    href: "/onboarding",
    title: "Profile wizard",
    note: "Preview only. Nothing you enter is stored yet.",
  },
  {
    href: "/brokers",
    title: "Broker list",
    note: "Unverified US seed list. Nothing can be sent yet.",
  },
];

export default function Home() {
  return (
    <main className="container mx-auto max-w-2xl px-4 py-16">
      <h1 className="text-3xl font-bold tracking-tight">remove-me</h1>
      <p className="text-muted-foreground mt-3">
        A self-hosted tool for sending privacy requests to data brokers from
        your own mailbox and tracking the replies.
      </p>

      <div className="mt-6 rounded-lg border p-4 text-sm">
        <p className="font-medium">Status: pre-alpha, not usable yet</p>
        <p className="text-muted-foreground mt-1">
          The app is being rebuilt to run entirely on your own machine with
          encrypted local storage. Saving a profile and preparing requests do
          not work yet.
        </p>
      </div>

      <ul className="mt-8 space-y-3">
        {sections.map((section) => (
          <li key={section.href}>
            <Link
              href={section.href}
              className="hover:bg-accent block rounded-lg border p-4 transition-colors"
            >
              <span className="font-medium">{section.title}</span>
              <span className="text-muted-foreground block text-sm">
                {section.note}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
