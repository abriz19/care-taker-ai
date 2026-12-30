import Link from "next/link";
import type { ReactNode } from "react";

import { AccountGate } from "~/components/modules/account/AccountGate";

export default function ManageLayout({ children }: { children: ReactNode }) {
  return (
    <AccountGate role="PROPERTY_MANAGER">
      <nav
        aria-label="Areas"
        className="mx-auto flex max-w-2xl flex-wrap gap-x-6 gap-y-2 px-4 pt-6"
      >
        <Link href="/manage" className="underline">
          Requests
        </Link>
        <Link href="/manage/properties" className="underline">
          Properties and tenants
        </Link>
      </nav>
      <main className="mx-auto max-w-2xl space-y-6 px-4 py-8">{children}</main>
    </AccountGate>
  );
}
