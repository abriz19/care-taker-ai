import type { ComponentProps } from "react";

import { cn } from "~/utils/cn";

export function Button({ className, ...props }: ComponentProps<"button">) {
  return (
    <button
      type="button"
      className={cn(
        "rounded-md bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}
