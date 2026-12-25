"use client";

import type { ComponentProps } from "react";

import { cn } from "~/utils/cn";
import { controlStyles } from "./control-styles";
import { useFieldControl } from "./Field";

export function Select({ className, ...props }: ComponentProps<"select">) {
  return (
    <select
      className={cn(controlStyles, className)}
      {...props}
      {...useFieldControl()}
    />
  );
}
