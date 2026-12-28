"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** Takes the focus when it appears. Leave it out while a new attempt runs. */
export function Failure({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    ref.current?.focus();
  }, []);

  return (
    <p ref={ref} role="alert" tabIndex={-1} className="text-sm text-red-700">
      {children}
    </p>
  );
}
