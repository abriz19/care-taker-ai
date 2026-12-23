import type { ComponentProps } from "react";

import { cn } from "~/utils/cn";

export function Card({ className, ...props }: ComponentProps<"section">) {
  return (
    <section
      className={cn(
        "space-y-3 rounded-lg border border-slate-200 bg-white p-4",
        className,
      )}
      {...props}
    />
  );
}
