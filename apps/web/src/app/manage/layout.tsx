import type { ReactNode } from "react";

import { AccountGate } from "~/components/modules/account/AccountGate";

export default function ManageLayout({ children }: { children: ReactNode }) {
  return (
    <AccountGate role="PROPERTY_MANAGER">
      <main className="mx-auto max-w-2xl space-y-6 px-4 py-8">{children}</main>
    </AccountGate>
  );
}
