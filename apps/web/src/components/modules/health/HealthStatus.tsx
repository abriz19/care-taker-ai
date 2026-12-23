"use client";

import { Button } from "~/components/ui/Button";
import { Card } from "~/components/ui/Card";
import { useHealth } from "./use-health";

export function HealthStatus() {
  const { data, error, isPending, isFetching, refetch } = useHealth();

  return (
    <Card aria-labelledby="health-title">
      <h2 id="health-title" className="font-medium">
        Backend
      </h2>
      {isPending && <p role="status">Checking…</p>}
      {error && (
        <p role="alert" className="text-red-700">
          {error.message}
        </p>
      )}
      {data && !error && (
        <dl className="grid grid-cols-2 gap-1 text-sm">
          <dt>Status</dt>
          <dd>{data.health.status}</dd>
          <dt>Database</dt>
          <dd>{data.health.database}</dd>
        </dl>
      )}
      <Button disabled={isFetching} onClick={() => void refetch()}>
        Check again
      </Button>
    </Card>
  );
}
