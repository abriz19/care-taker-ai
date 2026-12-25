import type { Metadata } from "next";

import { RequestDetail } from "~/components/modules/tenant-requests/RequestDetail";

export const metadata: Metadata = { title: "Your request" };

export default async function RequestPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  return <RequestDetail id={id} />;
}
