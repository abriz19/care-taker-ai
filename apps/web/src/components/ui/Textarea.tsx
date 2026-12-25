"use client";

import type { ComponentProps } from "react";

import { cn } from "~/utils/cn";
import { controlStyles } from "./control-styles";
import { useFieldControl } from "./Field";

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return (
    <textarea
      className={cn(controlStyles, className)}
      {...props}
      {...useFieldControl()}
    />
  );
}
