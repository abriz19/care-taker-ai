import { AccountGate } from "~/components/modules/account/AccountGate";

export default function ManagePage() {
  return (
    <AccountGate role="PROPERTY_MANAGER">
      <main className="mx-auto max-w-md space-y-6 px-4 py-16">
        <h1 className="text-2xl font-semibold">Maintenance requests</h1>
        <p>Nothing is available here yet.</p>
      </main>
    </AccountGate>
  );
}
