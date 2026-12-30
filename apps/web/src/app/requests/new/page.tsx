import type { Metadata } from "next";

import { NewRequest } from "~/components/modules/tenant-requests/NewRequest";

export const metadata: Metadata = { title: "Report a problem" };

export default function NewRequestPage() {
  return <NewRequest />;
}
