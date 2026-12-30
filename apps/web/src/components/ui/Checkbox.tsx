"use client";

import type { ComponentProps } from "react";

import { cn } from "~/utils/cn";
import { useFieldControl } from "./Field";

export function Checkbox({
  className,
  ...props
}: Omit<ComponentProps<"input">, "type">) {
  return (
    <input
      type="checkbox"
      className={cn(
        "size-4 shrink-0 accent-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:opacity-50",
        className,
      )}
      {...props}
      {...useFieldControl()}
    />
  );
}
