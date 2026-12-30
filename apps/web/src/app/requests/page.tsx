import type { Metadata } from "next";

import { MyRequests } from "~/components/modules/tenant-requests/MyRequests";

export const metadata: Metadata = { title: "Your requests" };

export default function RequestsPage() {
  return <MyRequests />;
}
