"use client";

import {
  createContext,
  useContext,
  useId,
  useMemo,
  type AriaAttributes,
  type ReactNode,
} from "react";

type FieldControlProps = { id?: string } & Pick<
  AriaAttributes,
  "aria-describedby" | "aria-invalid"
>;

const FieldContext = createContext<FieldControlProps>({});

/** What a control inside a Field needs, so the label and texts belong to it. */
export const useFieldControl = () => useContext(FieldContext);

export function Field({
  label,
  error,
  hint,
  children,
}: {
  label: ReactNode;
  error?: ReactNode;
  hint?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : null;
  const errorId = error ? `${id}-error` : null;
  const control = useMemo(() => {
    const describedBy = [hintId, errorId].filter(Boolean).join(" ");

    return {
      id,
      ...(describedBy && { "aria-describedby": describedBy }),
      ...(errorId && { "aria-invalid": true }),
    };
  }, [id, hintId, errorId]);

  return (
    <div className="space-y-1">
      {/* A checkbox goes in front of its label, other controls below it. */}
      <div className="flex flex-col gap-1 has-[input[type=checkbox]]:flex-row-reverse has-[input[type=checkbox]]:items-center has-[input[type=checkbox]]:justify-end has-[input[type=checkbox]]:gap-2">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
        </label>
        <FieldContext value={control}>{children}</FieldContext>
      </div>
      {hintId && (
        <p id={hintId} className="text-sm text-slate-600">
          {hint}
        </p>
      )}
      {errorId && (
        <p id={errorId} className="text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
