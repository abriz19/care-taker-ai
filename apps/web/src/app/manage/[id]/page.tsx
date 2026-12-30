import type { Metadata } from "next";

import { ManagedRequestDetail } from "~/components/modules/managed-requests/ManagedRequestDetail";

export const metadata: Metadata = { title: "Maintenance request" };

export default async function ManagedRequestPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  return <ManagedRequestDetail id={id} />;
}
