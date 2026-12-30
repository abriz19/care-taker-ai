import Link from "next/link";
import type { ReactNode } from "react";

export function SavedNotice({
  requestId,
  children,
}: {
  requestId: string;
  children?: ReactNode;
}) {
  return (
    <div className="space-y-2 rounded-lg border-2 border-slate-900 bg-white p-4">
      <p className="font-semibold">Your request is saved</p>
      {children}
      <p>
        <Link href={`/requests/${requestId}`} className="underline">
          View your request
        </Link>
      </p>
    </div>
  );
}
