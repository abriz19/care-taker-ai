import type { SafetyGuidance } from "@abriz/types";

/** The API's words, unchanged. */
export function SafetyGuidanceList({
  guidance,
}: {
  guidance: SafetyGuidance[];
}) {
  return (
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
  );
}
