"use client";

import Link from "next/link";

import { formatDateTime, STATUS_TEXT } from "./labels";
import { LoadFailed } from "./LoadFailed";
import { useMyRequests } from "./use-tenant-requests";

export function MyRequests() {
  const { data, error, refetch } = useMyRequests();

  return (
    <>
      <h1 className="text-2xl font-semibold">Your requests</h1>
      <p>
        <Link
          href="/requests/new"
          className="inline-block rounded-md bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-700"
        >
          Report a problem
        </Link>
      </p>
      <LoadFailed message={error?.message} onRetry={() => void refetch()} />
      <p role="status">{!data && !error && "Loading…"}</p>
      {data?.myMaintenanceRequests.length === 0 && (
        <p>You have not sent a request yet.</p>
      )}
      {data && (
        <ul aria-label="Your requests" className="space-y-3">
          {data.myMaintenanceRequests.map((request) => (
            <li key={request.id}>
              <Link
                href={`/requests/${request.id}`}
                className="block space-y-1 rounded-lg border border-slate-200 bg-white p-4 hover:border-slate-400"
              >
                <span
                  className={
                    request.status === "EMERGENCY"
                      ? "block font-semibold text-red-700"
                      : "block font-semibold"
                  }
                >
                  {STATUS_TEXT[request.status].label}
                </span>
                <span className="line-clamp-2 break-words">
                  {request.description}
                </span>
                <span className="block text-sm text-slate-600">
                  {request.unit.label}, {request.unit.propertyName} · Sent{" "}
                  {formatDateTime(request.createdAt)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
