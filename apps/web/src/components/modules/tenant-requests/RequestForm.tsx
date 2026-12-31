"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from "react";

import { toApiError } from "@abriz/shared";
import {
  CreatePhotoUploadDocument,
  type SafetyHazard,
  type UnitFieldsFragment,
} from "@abriz/types";

import { Button } from "~/components/ui/Button";
import { Checkbox } from "~/components/ui/Checkbox";
import { Field } from "~/components/ui/Field";
import { Input } from "~/components/ui/Input";
import { Select } from "~/components/ui/Select";
import { Textarea } from "~/components/ui/Textarea";
import { apiClient } from "~/libs/api/client";
import { EmergencyNotice } from "./EmergencyNotice";
import {
  createSubmissionId,
  emptyForm,
  MAX_VISITS,
  toFormErrors,
  toSubmission,
  type FormValues,
  type VisitRow,
} from "./form-data";
import { HAZARD_CHOICES, missingPhotosText } from "./labels";
import { PhotoField } from "./PhotoField";
import { REFUSED_PHOTO, usePhotoSending } from "./PhotoSending";
import { usePhotoUploads } from "./PhotoUploads";
import { SavedNotice } from "./SavedNotice";
import { isTypingAgain } from "./typing";
import {
  useSubmitRequest,
  type SentForm,
  type SubmitAnswer,
} from "./use-tenant-requests";

type Errors = Record<string, string>;

interface Failure {
  heading: string;
  message?: string;
  /** Not there when the form held the send back. */
  sent?: SentForm;
}

const SLOW_AFTER = 10_000;

const NOT_SENT: Failure = { heading: "Your request was not sent" };
const HOME_GONE: Failure = {
  heading: "This home is no longer linked to your account",
  message: "Check which home is chosen before you send again.",
};
// Without an answer the request may have been stored all the same.
const UNCONFIRMED =
  "We could not confirm that your request was sent. Please send it again.";

/** The form's order, which the list of errors follows. */
const FIELD_ORDER = [
  "reportedHazards",
  "unitId",
  "description",
  "photoUploadIds",
  "visitWindows",
  "accessInstructions",
  "contactName",
  "contactPhone",
  "contactEmail",
];
const VISIT_FIELD = /^visitWindows\.(\d+)\.(startsAt|endsAt)$/;

const sortKey = (name: string) => {
  const index = FIELD_ORDER.indexOf(name.split(".")[0] ?? "");
  const inVisit = name.replace("startsAt", "1").replace("endsAt", "2");

  return `${index === -1 ? FIELD_ORDER.length : index} ${inVisit}`;
};

/** Error fields shown at a control; the rest is listed with the failure. */
const isShownAtControl = (name: string, visits: number, units: number) => {
  const [, row] = VISIT_FIELD.exec(name) ?? [];
  if (row !== undefined) return Number(row) < visits;
  if (name === "unitId") return units > 1;

  return FIELD_ORDER.includes(
    name.startsWith("photoUploadIds.") ? "photoUploadIds" : name,
  );
};

function Group({
  legend,
  hint,
  error,
  children,
}: {
  legend: string;
  hint: ReactNode;
  error: string | undefined;
  children: (errorId: string | undefined) => ReactNode;
}) {
  const id = useId();
  const errorId = error ? `${id}-error` : undefined;

  return (
    <fieldset
      aria-describedby={[`${id}-hint`, errorId].filter(Boolean).join(" ")}
      className="space-y-3"
    >
      <legend className="font-medium">{legend}</legend>
      <p id={`${id}-hint`} className="text-sm text-slate-600">
        {hint}
      </p>
      {children(errorId)}
      {errorId && (
        <p id={errorId} className="text-sm text-red-700">
          {error}
        </p>
      )}
    </fieldset>
  );
}

/**
 * Why the request was not sent, and that it is saved after all, above the fields.
 * Always there, so that screen readers announce what appears in it.
 */
function SendSummary({
  ref,
  saved,
  failure,
  errors,
  isAtControl,
  onSelect,
}: {
  ref: RefObject<HTMLDivElement | null>;
  saved: { id: string; advice: string } | undefined;
  failure: Failure | null;
  errors: Errors;
  isAtControl: (name: string) => boolean;
  onSelect: (name: string) => void;
}) {
  const listed = Object.entries(errors).sort(([a], [b]) =>
    sortKey(a).localeCompare(sortKey(b)),
  );

  return (
    <div
      ref={ref}
      role="alert"
      tabIndex={-1}
      className={failure || saved ? "space-y-4" : undefined}
    >
      {failure && (
        <div className="space-y-2 rounded-lg border-2 border-red-700 bg-white p-4 text-red-700">
          <p className="font-semibold">{failure.heading}</p>
          {failure.message && <p>{failure.message}</p>}
          {listed.length > 0 && (
            <ul className="list-disc space-y-1 pl-5">
              {listed.map(([name, text]) => {
                const [, row, end] = VISIT_FIELD.exec(name) ?? [];
                const where =
                  row === undefined
                    ? ""
                    : `Visit ${Number(row) + 1}, ${end === "startsAt" ? "from" : "until"}: `;

                return (
                  <li key={name}>
                    {isAtControl(name) ? (
                      <a
                        href={`#${name}`}
                        className="underline"
                        onClick={(event) => {
                          event.preventDefault();
                          onSelect(name);
                        }}
                      >
                        {where}
                        {text}
                      </a>
                    ) : (
                      text
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
      {saved && (
        <SavedNotice requestId={saved.id}>
          <p>{saved.advice}</p>
        </SavedNotice>
      )}
    </div>
  );
}

/** What to do about a form beside a saved request, and what that one lacks. */
function savedNotice(
  saved: SubmitAnswer,
  holds: (sent: SentForm) => boolean,
  sending: SentForm | undefined,
  hasAllPhotos: boolean,
): string {
  const advice = savedAdvice(saved, holds, sending, hasAllPhotos);

  return saved.missingPhotos === 0
    ? advice
    : `${advice} ${missingPhotosText(saved.missingPhotos)}`;
}

function savedAdvice(
  saved: SubmitAnswer,
  holds: (sent: SentForm) => boolean,
  sending: SentForm | undefined,
  hasAllPhotos: boolean,
): string {
  if (holds(saved)) {
    // Not all that is in the form, when a photo is missing.
    const what =
      saved.missingPhotos === 0 && hasAllPhotos
        ? "is in the form"
        : "you wrote";

    return `What ${what} has reached us. You do not need to send it again.`;
  }
  if (sending === undefined) {
    return "You changed the form since. Send it to report this too.";
  }

  return holds(sending)
    ? "You changed the form since. It is being sent now."
    : "A report is being sent without what you changed after pressing Send. Send that afterwards.";
}

const createPhotoUpload = async () =>
  (await apiClient.request(CreatePhotoUploadDocument, {})).createPhotoUpload;

/** Whether what reached us holds all of another send: its text and photos. */
const covers = (saved: SentForm, sent: SentForm) =>
  saved.content === sent.content &&
  sent.chosenPhotos.every((key) => saved.chosenPhotos.includes(key));

/** For a control whose error is the group's, not its own. */
const invalidBy = (errorId: string | undefined) =>
  errorId ? { "aria-invalid": true, "aria-describedby": errorId } : {};

export function RequestForm({
  units,
  noticeRef,
  saved,
  holdsRef,
  onTyped,
  onSend,
  onAnswer,
  onRefused,
}: {
  units: UnitFieldsFragment[];
  /** The page's emergency notice, which a failure brings into view. */
  noticeRef: RefObject<HTMLElement | null>;
  /** An answer that came after giving up: what it sent is stored. */
  saved: SubmitAnswer | undefined;
  /** Kept up to date: whether the form holds nothing that a send did not have. */
  holdsRef: RefObject<(sent: SentForm) => boolean>;
  /** The tenant entered something, which leaving the page would lose. */
  onTyped: () => void;
  /** Send was pressed, whatever comes of it. */
  onSend: () => void;
  onAnswer: (answer: SubmitAnswer) => void;
  /**
   * Loads the homes again: they may not be what the form was filled in for, and
   * a refused sign-in shows itself there.
   */
  onRefused: () => void;
}) {
  // The same for every attempt, so the backend can tell a repeat.
  const [submissionId] = useState(createSubmissionId);
  const [values, setValues] = useState(emptyForm);
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<Failure | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const photosNoteId = useId();
  const summaryRef = useRef<HTMLDivElement>(null);
  const slowRef = useRef<HTMLDivElement>(null);
  const nextVisitKey = useRef(1);
  const visitToFocus = useRef<number | null>(null);
  // Where the focus was and what the form held at the last Send.
  const sendRef = useRef<{ from: Element | null; content: string }>({
    from: null,
    content: "",
  });

  const onlyUnit = units.length === 1 ? units[0] : undefined;
  const isLinked = (id: string) => units.some((unit) => unit.id === id);
  const unitId = onlyUnit?.id ?? (isLinked(values.unitId) ? values.unitId : "");
  // The home the form was last about, to say so when it is taken away.
  const [homeId, setHomeId] = useState(unitId);
  if (homeId !== unitId) {
    setHomeId(unitId);
    if (homeId && !isLinked(homeId)) setFailure({ ...HOME_GONE });
  }
  const isDangerTicked = values.hazards.length > 0;
  // As text, to see changes. A date that the browser reports as badInput is not
  // in it, so half a visit time alone is no change.
  const content = JSON.stringify(
    toSubmission(values, submissionId, unitId, () => false).input,
  );
  const uploads = usePhotoUploads(async () => {
    try {
      return await createPhotoUpload();
    } catch (error) {
      if (toApiError(error).kind === "unauthorized") onRefused();
      throw error;
    }
  });
  const photoSending = usePhotoSending(uploads, content);
  const withoutPhotosRef = useRef(false);

  // A photo that was chosen since a send is a change, as other text is.
  const holds = (sent: SentForm) =>
    sent.content === content && !photoSending.hasAddedTo(sent.chosenPhotos);
  const contentRef = useRef(content);
  // Before any answer can arrive that has to compare them.
  useLayoutEffect(() => {
    contentRef.current = content;
    holdsRef.current = holds;
  });
  // Only exactly what is saved is held back: a danger or a correction goes out.
  const savedInForm = saved && holds(saved) ? saved : undefined;

  const submit = useSubmitRequest({
    onAnswer: (answer) => {
      // Out of date now: a failure to send no more than this and, when the form
      // holds it, one of a send that the form itself held back.
      const isInForm = holdsRef.current(answer);
      setFailure((current) =>
        current && (current.sent ? covers(answer, current.sent) : isInForm)
          ? null
          : current,
      );
      if (isInForm) clearErrors("reportedHazards");
      onAnswer(answer);
    },
    onError: (error, submission) => {
      const apiError = toApiError(error);
      const { kind, fieldErrors, message } = apiError;
      const sent: SentForm = submission;
      const { storageDown, rest, gone } = photoSending.fail(
        apiError,
        sent.content,
        submission.input.photoUploadIds,
      );
      if (storageDown) {
        setErrors({ photoUploadIds: storageDown });
        setFailure({ ...NOT_SENT, sent });
      } else if (Object.keys(fieldErrors).length > 0) {
        const atForm = toFormErrors(rest, submission, values.visits);
        const atPhotos = [atForm.photoUploadIds, ...gone]
          .filter(Boolean)
          .join(" ");
        setErrors({
          ...atForm,
          ...(atPhotos && { photoUploadIds: atPhotos }),
        });
        setFailure({ ...NOT_SENT, sent });
      } else if (kind === "network" || kind === "server") {
        setFailure({ heading: UNCONFIRMED, message, sent });
      } else {
        setFailure({ ...NOT_SENT, message, sent });
        // It may be the home: a tenancy can end while the form is open.
        onRefused();
      }
    },
  });

  const showSummary = useCallback(() => {
    const { from, content } = sendRef.current;
    if (isTypingAgain(from, contentRef.current !== content)) return;
    noticeRef.current?.scrollIntoView?.({ block: "start" });
    summaryRef.current?.focus({ preventScroll: true });
  }, [noticeRef]);
  // Each attempt that fails sets a new object, also with the same words.
  useEffect(() => {
    if (failure) showSummary();
  }, [failure, showSummary]);
  // Apart from the failure, whose removal at the next send must not move the page.
  useEffect(() => {
    if (saved) showSummary();
  }, [saved, showSummary]);

  const { isPending, submittedAt } = submit;
  const [slowAttempt, setSlowAttempt] = useState<number>();
  useEffect(() => {
    if (!isPending) return;
    const timer = setTimeout(() => setSlowAttempt(submittedAt), SLOW_AFTER);

    return () => clearTimeout(timer);
  }, [isPending, submittedAt]);
  const isSlow = isPending && slowAttempt === submittedAt;
  useEffect(() => {
    if (isSlow) slowRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [isSlow]);

  const focusField = (name: string) => {
    const [, photo] = REFUSED_PHOTO.exec(name) ?? [];
    if (photo !== undefined) {
      const rows = formRef.current?.querySelectorAll(
        '[aria-label="Chosen photos"] > li',
      );
      rows?.[Number(photo)]?.querySelector("button")?.focus();

      return;
    }
    const control = name === "visitWindows" ? `${name}.0.startsAt` : name;
    formRef.current?.querySelector<HTMLElement>(`[name="${control}"]`)?.focus();
  };
  useEffect(() => {
    if (visitToFocus.current === null) return;
    const name = `visitWindows.${visitToFocus.current}.startsAt`;
    formRef.current?.querySelector<HTMLElement>(`[name="${name}"]`)?.focus();
    visitToFocus.current = null;
  }, [values.visits]);

  const set = <Name extends keyof FormValues>(
    name: Name,
    value: FormValues[Name],
  ) => {
    setValues((current) => ({ ...current, [name]: value }));
  };
  const clearErrors = (prefix: string) => {
    setErrors((current) =>
      Object.fromEntries(
        Object.entries(current).filter(([name]) => !name.startsWith(prefix)),
      ),
    );
  };

  const toggleHazard = (hazard: SafetyHazard, isTicked: boolean) => {
    setValues((current) => ({
      ...current,
      noneOfThese: false,
      hazards: isTicked
        ? [...current.hazards, hazard]
        : current.hazards.filter((value) => value !== hazard),
    }));
    clearErrors("reportedHazards");
  };
  const toggleNone = (isTicked: boolean) => {
    setValues((current) => ({
      ...current,
      noneOfThese: isTicked,
      hazards: [],
    }));
    clearErrors("reportedHazards");
  };

  const setVisit = (key: number, change: Partial<VisitRow>) => {
    setValues((current) => ({
      ...current,
      visits: current.visits.map((visit) =>
        visit.key === key ? { ...visit, ...change } : visit,
      ),
    }));
  };
  const addVisit = () => {
    const key = nextVisitKey.current++;
    visitToFocus.current = values.visits.length;
    setValues((current) => ({
      ...current,
      visits: [...current.visits, { key, startsAt: "", endsAt: "" }],
    }));
  };
  const removeVisit = (key: number, row: number) => {
    // The visit that moves into its place, or else the one before it.
    visitToFocus.current = Math.min(row, values.visits.length - 2);
    setValues((current) => ({
      ...current,
      visits: current.visits.filter((visit) => visit.key !== key),
    }));
    clearErrors("visitWindows");
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const isWithoutPhotos = withoutPhotosRef.current;
    withoutPhotosRef.current = false;
    if (submit.isPending || savedInForm) return;
    onSend();
    const form = event.currentTarget;
    sendRef.current = { from: document.activeElement, content };

    const missing: Errors = {
      ...(!isDangerTicked &&
        !values.noneOfThese && {
          reportedHazards:
            "Tick what is happening, or tick “None of these” if nothing is.",
        }),
      ...(!unitId && { unitId: "Choose the home this is about." }),
    };
    setErrors(missing);
    if (Object.keys(missing).length > 0) {
      setFailure({ ...NOT_SENT });

      return;
    }
    setFailure(null);

    const isHalfTyped = (row: number) =>
      ["startsAt", "endsAt"].some((end) => {
        const control = form.elements.namedItem(`visitWindows.${row}.${end}`);

        return control instanceof HTMLInputElement && control.validity.badInput;
      });
    const submission = toSubmission(values, submissionId, unitId, isHalfTyped);
    const photoUploadIds = photoSending.send(isWithoutPhotos);
    submit.mutate({
      ...submission,
      input: { ...submission.input, photoUploadIds },
      content,
      chosenPhotos: uploads.photos.map(({ key }) => key),
    });
  };

  // What is on its way, unless it is what is saved.
  const sending =
    submit.isPending && !(saved && covers(saved, submit.variables))
      ? submit.variables
      : undefined;

  const note = photoSending.note(
    savedInForm?.photoUploadIds,
    submit.isPending ? submit.variables.input.photoUploadIds : undefined,
  );

  const textField = (
    name: "contactName" | "contactPhone" | "contactEmail",
    label: string,
    type: string,
    autoComplete: string,
  ) => (
    <Field label={label} error={errors[name]}>
      <Input
        type={type}
        name={name}
        autoComplete={autoComplete}
        value={values[name]}
        onChange={(event) => {
          set(name, event.target.value);
          clearErrors(name);
        }}
      />
    </Field>
  );

  return (
    // noValidate: the browser must not hold back a report of a danger.
    <form
      ref={formRef}
      noValidate
      onChange={onTyped}
      onSubmit={handleSubmit}
      className="space-y-6"
    >
      <SendSummary
        ref={summaryRef}
        saved={
          saved && {
            id: saved.request.id,
            advice: savedNotice(
              saved,
              holds,
              sending,
              photoSending.hasAll(saved.photoUploadIds),
            ),
          }
        }
        failure={failure}
        errors={{ ...errors, ...photoSending.refused }}
        isAtControl={(name) =>
          isShownAtControl(name, values.visits.length, units.length)
        }
        onSelect={focusField}
      />
      <Group
        legend="Is any of this happening right now?"
        hint="Required. Tick all that apply, or “None of these”."
        error={errors.reportedHazards}
      >
        {(errorId) => (
          <>
            {HAZARD_CHOICES.map(({ value, label }) => (
              <Field key={value} label={label}>
                <Checkbox
                  {...invalidBy(errorId)}
                  name="reportedHazards"
                  checked={values.hazards.includes(value)}
                  onChange={(event) =>
                    toggleHazard(value, event.target.checked)
                  }
                />
              </Field>
            ))}
            <Field label="None of these">
              <Checkbox
                {...invalidBy(errorId)}
                name="reportedHazards"
                checked={values.noneOfThese}
                onChange={(event) => toggleNone(event.target.checked)}
              />
            </Field>
            {/* Always there, so screen readers announce what appears in it. */}
            <div role="status">
              {isDangerTicked && (
                <p className="font-semibold text-red-800">
                  If you are in danger, leave and call your local emergency
                  number now. You can send this form afterwards.
                </p>
              )}
            </div>
          </>
        )}
      </Group>

      {onlyUnit ? (
        <p className="break-words">
          <span className="block text-sm font-medium">Home</span>
          {onlyUnit.label}, {onlyUnit.propertyName}, {onlyUnit.propertyAddress}
        </p>
      ) : (
        <Field label="Which home is this about?" error={errors.unitId}>
          <Select
            name="unitId"
            value={unitId}
            onChange={(event) => {
              set("unitId", event.target.value);
              clearErrors("unitId");
            }}
          >
            <option value="">Choose a home</option>
            {units.map((unit) => (
              <option key={unit.id} value={unit.id}>
                {unit.label}, {unit.propertyName}, {unit.propertyAddress}
              </option>
            ))}
          </Select>
        </Field>
      )}

      <Field
        label="What is the problem?"
        hint="3 to 2000 characters."
        error={errors.description}
      >
        <Textarea
          name="description"
          rows={5}
          value={values.description}
          onChange={(event) => {
            set("description", event.target.value);
            clearErrors("description");
          }}
        />
      </Field>

      <PhotoField
        uploads={{
          ...uploads,
          // Another choice of photos ends what was said about the last one.
          add: (files) => {
            clearErrors("photoUploadIds");

            return uploads.add(files);
          },
          remove: (key) => {
            clearErrors("photoUploadIds");
            uploads.remove(key);
          },
        }}
        error={errors.photoUploadIds}
        // Without its photos, a repeat could be stored a second time.
        onSendWithout={
          photoSending.isRepeat
            ? undefined
            : () => {
                withoutPhotosRef.current = true;
                formRef.current?.requestSubmit();
              }
        }
      />

      <Group
        legend="When can someone visit?"
        hint={
          isDangerTicked
            ? "Optional, because you ticked a danger above."
            : "Add at least one time, at most five. Not needed if you tick a danger above."
        }
        error={errors.visitWindows}
      >
        {(errorId) => (
          <>
            {values.visits.map((visit, row) => (
              <div key={visit.key} className="flex flex-wrap items-start gap-2">
                {(["startsAt", "endsAt"] as const).map((end) => {
                  const name = `visitWindows.${row}.${end}`;

                  return (
                    <div key={end} className="min-w-48 flex-1">
                      <Field
                        label={`Visit ${row + 1}: ${end === "startsAt" ? "from" : "until"}`}
                        error={errors[name]}
                      >
                        <Input
                          {...(row === 0 && invalidBy(errorId))}
                          type="datetime-local"
                          name={name}
                          value={visit[end]}
                          onChange={(event) => {
                            setVisit(visit.key, { [end]: event.target.value });
                            clearErrors("visitWindows");
                          }}
                        />
                      </Field>
                    </div>
                  );
                })}
                {values.visits.length > 1 && (
                  <Button
                    className="mt-6"
                    aria-label={`Remove visit ${row + 1}`}
                    onClick={() => removeVisit(visit.key, row)}
                  >
                    Remove
                  </Button>
                )}
              </div>
            ))}
            {values.visits.length < MAX_VISITS && (
              <Button onClick={addVisit}>Add another time</Button>
            )}
          </>
        )}
      </Group>

      <Field label="Someone may enter my home when I am not there">
        <Checkbox
          checked={values.permissionToEnter}
          onChange={(event) => set("permissionToEnter", event.target.checked)}
        />
      </Field>
      <Field
        label="How to get in (optional)"
        hint="Up to 500 characters."
        error={errors.accessInstructions}
      >
        <Textarea
          name="accessInstructions"
          rows={2}
          value={values.accessInstructions}
          onChange={(event) => {
            set("accessInstructions", event.target.value);
            clearErrors("accessInstructions");
          }}
        />
      </Field>
      {textField("contactName", "Your name", "text", "name")}
      {textField("contactPhone", "Phone number", "tel", "tel")}
      {textField("contactEmail", "Email address (optional)", "email", "email")}

      <Button
        type="submit"
        className="w-full"
        disabled={submit.isPending || Boolean(savedInForm)}
        aria-describedby={note ? photosNoteId : undefined}
      >
        {submit.isPending ? "Sending…" : "Send request"}
      </Button>
      {note && (
        <p id={photosNoteId} className="text-sm font-medium">
          {note}
        </p>
      )}
      {/* Below the button, so that it does not push the button out of view. */}
      <div ref={slowRef} role="status">
        {isSlow && (
          <div className="space-y-3">
            <p className="font-semibold">This is taking longer than usual.</p>
            <EmergencyNotice />
          </div>
        )}
      </div>
    </form>
  );
}
