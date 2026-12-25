import { useEffect, useRef } from "react";

import type { SafetyGuidance } from "@abriz/types";

/**
 * The API's words, unchanged. Takes the focus when it appears, so that it is
 * announced and cannot be missed: put it first on the page.
 */
export function SafetyGuidanceList({
  guidance,
  headingAs: Heading,
}: {
  guidance: SafetyGuidance[];
  headingAs: "h1" | "h2";
}) {
  const regionRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    window.scrollTo(0, 0);
    regionRef.current?.focus({ preventScroll: true });
  }, []);

  return (
    <div
      ref={regionRef}
      tabIndex={-1}
      role="region"
      aria-labelledby="emergency-title"
      className="space-y-3"
    >
      <Heading id="emergency-title" className="text-2xl font-bold text-red-800">
        Emergency: read this now
      </Heading>
      <div className="space-y-4 rounded-lg border-2 border-red-700 bg-red-50 p-4 text-red-900">
        {guidance.map(({ title, steps }) => (
          <section key={title} className="space-y-2">
            <h2 className="text-lg font-semibold">{title}</h2>
            <ol className="list-decimal space-y-1 pl-5">
              {steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </section>
        ))}
      </div>
    </div>
  );
}
