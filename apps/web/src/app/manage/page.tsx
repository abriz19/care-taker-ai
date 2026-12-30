import type { Metadata } from "next";
import { Suspense } from "react";

import { ManagedRequestList } from "~/components/modules/managed-requests/ManagedRequestList";

export const metadata: Metadata = { title: "Maintenance requests" };

export default function ManagePage() {
  // useSearchParams in a prerendered page needs this boundary.
  return (
    <Suspense fallback={<p>Loading…</p>}>
      <ManagedRequestList />
    </Suspense>
  );
}
