"use client";

import { Button } from "~/components/ui/Button";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="mx-auto max-w-md space-y-4 px-4 py-16">
      <h1 className="text-2xl font-semibold">Something went wrong</h1>
      <Button onClick={reset}>Try again</Button>
    </main>
  );
}
