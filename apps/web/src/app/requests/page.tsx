import { AccountGate } from "~/components/modules/account/AccountGate";

export default function RequestsPage() {
  return (
    <AccountGate role="TENANT">
      <main className="mx-auto max-w-md space-y-6 px-4 py-16">
        <h1 className="text-2xl font-semibold">Your requests</h1>
        <p>Nothing is available here yet.</p>
      </main>
    </AccountGate>
  );
}
