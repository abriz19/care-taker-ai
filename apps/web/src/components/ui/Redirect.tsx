"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { LoadingPage } from "./LoadingPage";

/** Replaces the history entry, so the back button does not lead here again. */
export function Redirect({ to }: { to: string }) {
  const router = useRouter();

  useEffect(() => {
    router.replace(to);
  }, [router, to]);

  return <LoadingPage />;
}
