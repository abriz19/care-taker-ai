import type {
  SafetyHazard,
  SubmitMaintenanceRequestInput,
  VisitWindowInput,
} from "@abriz/types";

export const MAX_VISITS = 5;

export interface VisitRow {
  key: number;
  startsAt: string;
  endsAt: string;
}

export interface FormValues {
  hazards: SafetyHazard[];
  noneOfThese: boolean;
  unitId: string;
  description: string;
  visits: VisitRow[];
  permissionToEnter: boolean;
  accessInstructions: string;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
}

export const emptyForm = (): FormValues => ({
  hazards: [],
  noneOfThese: false,
  unitId: "",
  description: "",
  visits: [{ key: 0, startsAt: "", endsAt: "" }],
  permissionToEnter: false,
  accessInstructions: "",
  contactName: "",
  contactPhone: "",
  contactEmail: "",
});

/** A version 4 UUID. crypto.randomUUID is missing on pages served over http. */
export function createSubmissionId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const hex = Array.from(bytes, (byte, index) => {
    if (index === 6) return (byte & 0x0f) | 0x40;
    if (index === 8) return (byte & 0x3f) | 0x80;

    return byte;
  })
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");

  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-");
}

/** Pasted text can carry characters that the API refuses. */
export const cleanText = (text: string) =>
  text.replace(/(?![\t\n\r])[\p{Cc}\p{Surrogate}]/gu, "");

/** Also the invisible ones: a pasted phone number or address can carry them. */
const cleanContact = (text: string) => cleanText(text).replace(/\p{Cf}/gu, "");

const optional = (text: string) => text.trim() || null;

/** A datetime-local value is local time. Null when it is not a usable time. */
function toIso(value: string): string | null {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return null;
  const iso = date.toISOString();

  // Years beyond 9999 get another format, which the API cannot read.
  return iso.length === 24 ? iso : null;
}

export interface Submission {
  input: SubmitMaintenanceRequestInput;
  /** The form row of each visit that is sent, in order. */
  sentRows: number[];
  /** Rows with something in them that is not a start and an end. */
  unfinishedRows: number[];
  /** Finished visits exist that are not sent. */
  visitsHeldBack: boolean;
}

/**
 * Visit times never stop a submit here: only the backend knows whether the text
 * names a danger, which makes them optional.
 *
 * `isHalfTyped` tells about a date the browser does not report as a value.
 */
export function toSubmission(
  values: FormValues,
  submissionId: string,
  unitId: string,
  isHalfTyped: (row: number) => boolean,
): Submission {
  const windows: VisitWindowInput[] = [];
  const sentRows: number[] = [];
  const unfinishedRows: number[] = [];

  values.visits.forEach((visit, row) => {
    const startsAt = toIso(visit.startsAt);
    const endsAt = toIso(visit.endsAt);

    if (startsAt && endsAt) {
      windows.push({ startsAt, endsAt });
      sentRows.push(row);
    } else if (visit.startsAt || visit.endsAt || isHalfTyped(row)) {
      unfinishedRows.push(row);
    }
  });

  // Without a ticked danger nothing is sent while a row is unfinished, so that
  // no time is dropped silently: the backend then refuses, unless it finds a
  // danger in the text.
  const holdBack = unfinishedRows.length > 0 && values.hazards.length === 0;

  return {
    input: {
      submissionId,
      unitId,
      description: cleanText(values.description),
      // Chosen apart from the form's values, when it is sent.
      photoUploadIds: [],
      reportedHazards: values.hazards,
      visitWindows: holdBack ? [] : windows,
      permissionToEnter: values.permissionToEnter,
      accessInstructions: optional(cleanText(values.accessInstructions)),
      contactName: cleanText(values.contactName),
      contactPhone: cleanContact(values.contactPhone),
      contactEmail: optional(cleanContact(values.contactEmail)),
    },
    sentRows: holdBack ? [] : sentRows,
    unfinishedRows,
    visitsHeldBack: holdBack && windows.length > 0,
  };
}

const UNFINISHED = "Enter a date and time here, or remove this visit.";
const NO_VISIT = "Add a visit time, unless you tick a danger above.";

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_DAYS_AHEAD = 60;

/**
 * The backend's rules for a visit time, in its words. The backend decides: this
 * only words a send it has already refused, and never holds one back. It checks
 * visits only once all other fields are right, so without this a refused form
 * would report them one send late.
 */
function visitProblem(
  { startsAt, endsAt }: VisitWindowInput,
  now: number,
): { end: keyof VisitWindowInput; message: string } | undefined {
  const start = Date.parse(startsAt);
  const end = Date.parse(endsAt);

  if (end <= start) {
    return { end: "endsAt", message: "A visit must end after it starts." };
  }
  if (end <= now) {
    return { end: "endsAt", message: "A visit must end in the future." };
  }
  if (start > now + MAX_DAYS_AHEAD * DAY_MS) {
    return {
      end: "startsAt",
      message: `A visit must start within ${MAX_DAYS_AHEAD} days.`,
    };
  }
  if (end - start > DAY_MS) {
    return { end: "endsAt", message: "A visit can last at most 24 hours." };
  }

  return undefined;
}

function inPlainWords(
  field: string,
  message: string,
  input: SubmitMaintenanceRequestInput,
): string {
  // The technical messages begin with the name of the field. Others are
  // sentences already.
  if (!message.startsWith(field)) return message;

  switch (field) {
    case "unitId":
      return "Choose the home this is about.";
    case "description":
      return "Describe the problem in 3 to 2000 characters.";
    case "accessInstructions":
      return "Use at most 500 characters.";
    case "contactName":
      return input.contactName.trim()
        ? "Use at most 100 characters for your name."
        : "Enter your name.";
    case "contactPhone": {
      const { length } = input.contactPhone.trim();

      return length > 0 && (length < 5 || length > 30)
        ? "Enter a phone number of 5 to 30 characters."
        : "Enter a phone number: digits, spaces, + ( ) - only.";
    }
    case "contactEmail":
      return "Enter an email address like name@example.com, or leave it empty.";
    default:
      return message;
  }
}

/**
 * The backend's messages under the names of the form's fields: its visit numbers
 * count only the visits that were sent.
 */
export function toFormErrors(
  fieldErrors: Record<string, string[]>,
  { sentRows, unfinishedRows, input }: Submission,
  visits: VisitRow[],
): Record<string, string> {
  const errors: Record<string, string> = {};

  for (const [field, messages] of Object.entries(fieldErrors)) {
    const name = field.replace(
      /^visitWindows\.(\d+)\./,
      (match, index: string) => {
        const row = sentRows[Number(index)];

        return row === undefined ? match : `visitWindows.${row}.`;
      },
    );
    const [first] = messages;
    // The photos have one field, whichever of them the backend names.
    if (name.startsWith("photoUploadIds")) {
      if (first) {
        errors.photoUploadIds = first.includes("photoUploadIds")
          ? "A photo could not be used."
          : first;
      }
    } else if (name === "visitWindows") errors[name] = NO_VISIT;
    else if (first) errors[name] = inPlainWords(name, first, input);
  }

  if (input.reportedHazards.length > 0) return errors;

  // The backend checks the visits only after the fields: say it now.
  if (input.visitWindows.length === 0) errors.visitWindows = NO_VISIT;
  input.visitWindows.forEach((visit, index) => {
    const problem = visitProblem(visit, Date.now());
    const row = sentRows[index];
    if (problem && row !== undefined) {
      errors[`visitWindows.${row}.${problem.end}`] ??= problem.message;
    }
  });
  if (unfinishedRows.length > 0) {
    delete errors.visitWindows;
    for (const row of unfinishedRows) {
      for (const end of ["startsAt", "endsAt"] as const) {
        if (!toIso(visits[row]?.[end] ?? "")) {
          errors[`visitWindows.${row}.${end}`] = UNFINISHED;
        }
      }
    }
  }

  return errors;
}
