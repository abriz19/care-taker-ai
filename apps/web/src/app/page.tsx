import { HealthStatus } from "~/components/modules/health/HealthStatus";

export default function HomePage() {
  return (
    <main className="mx-auto max-w-md space-y-6 px-4 py-16">
      <h1 className="text-2xl font-semibold">care-taker-ai</h1>
      <HealthStatus />
    </main>
  );
}
