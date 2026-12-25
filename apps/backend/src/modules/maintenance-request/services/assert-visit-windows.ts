import { UnprocessableEntityException } from "@nestjs/common";

import type { FieldErrors } from "@infrastructure/validation";

export interface VisitWindow {
  startsAt: Date;
  endsAt: Date;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_DAYS_AHEAD = 60;

function problemWith(
  { startsAt, endsAt }: VisitWindow,
  now: Date,
): { field: keyof VisitWindow; message: string } | undefined {
  if (endsAt <= startsAt) {
    return { field: "endsAt", message: "A visit must end after it starts." };
  }
  if (endsAt <= now) {
    return { field: "endsAt", message: "A visit must end in the future." };
  }
  if (startsAt.getTime() > now.getTime() + MAX_DAYS_AHEAD * DAY_MS) {
    return {
      field: "startsAt",
      message: `A visit must start within ${MAX_DAYS_AHEAD} days.`,
    };
  }
  if (endsAt.getTime() - startsAt.getTime() > DAY_MS) {
    return { field: "endsAt", message: "A visit can last at most 24 hours." };
  }

  return undefined;
}

/** Those that keep all the rules below. */
export const usableVisitWindows = (
  windows: VisitWindow[],
  now: Date,
): VisitWindow[] => windows.filter((window) => !problemWith(window, now));

/** The rules that depend on the time of the submit. Same error shape as input validation. */
export function assertVisitWindows(windows: VisitWindow[], now: Date): void {
  const errors: FieldErrors = {};
  if (windows.length === 0) {
    errors.visitWindows = ["visitWindows must contain at least 1 elements"];
  }
  windows.forEach((window, index) => {
    const problem = problemWith(window, now);
    if (problem) {
      errors[`visitWindows.${index}.${problem.field}`] = [problem.message];
    }
  });

  const message = Object.values(errors)[0]?.[0];
  if (message) throw new UnprocessableEntityException({ message, errors });
}
