import type { Ref } from "react";

/** No fixed number: it differs between countries. */
export function EmergencyNotice({ ref }: { ref?: Ref<HTMLElement> }) {
  return (
    <aside
      ref={ref}
      aria-label="Emergency advice"
      className="scroll-mt-4 space-y-1 rounded-lg border-2 border-red-700 bg-red-50 p-4 text-red-900"
    >
      <p className="font-semibold">In immediate danger?</p>
      <p>
        Get yourself and others to safety and call your local emergency number.
        Do not wait for this form: sending it does not call emergency services.
      </p>
    </aside>
  );
}
