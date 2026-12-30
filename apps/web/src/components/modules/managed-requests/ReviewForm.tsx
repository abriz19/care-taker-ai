"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";

import { toApiError } from "@abriz/shared";
import type {
  MaintenanceCategory,
  ManagedRequestFieldsFragment,
  RequestStatus,
  Urgency,
} from "@abriz/types";

import { Button } from "~/components/ui/Button";
import { Field } from "~/components/ui/Field";
import { Select } from "~/components/ui/Select";
import {
  CATEGORY_LABELS,
  HAZARD_LABELS,
  labelOf,
  STATUS_LABELS,
  URGENCY_LABELS,
} from "./labels";
import { useReviewRequest } from "./use-managed-requests";

interface Choice {
  category?: string;
  urgency?: string;
}

/** Who says what the field starts with. */
function source(
  labels: Record<string, string>,
  stored: string | null | undefined,
  suggested: string | undefined,
  isByManager: boolean,
): string {
  if (stored) {
    const by = isByManager ? "chosen by a manager" : "from the AI's assessment";

    return `Now: ${labelOf(labels, stored)}, ${by}.`;
  }

  return suggested
    ? `Suggested by the AI: ${labelOf(labels, suggested)}. Not decided yet.`
    : "No suggestion yet.";
}

/** What speaks against lowering an emergency that no rule raised. */
function Report({
  request: { hazards, triage },
}: {
  request: ManagedRequestFieldsFragment;
}) {
  const dangers = [...new Set([...hazards, ...(triage?.hazards ?? [])])];
  if (!triage && dangers.length === 0) return <p>There is no AI report.</p>;

  return (
    <>
      <p className="font-medium">The AI reported:</p>
      <ul className="list-disc break-words pl-5">
        {triage && <li>Urgency: {labelOf(URGENCY_LABELS, triage.urgency)}</li>}
        {dangers.length > 0 && (
          <li>
            Dangers:{" "}
            {dangers.map((hazard) => labelOf(HAZARD_LABELS, hazard)).join(", ")}
          </li>
        )}
        {triage && triage.safetyConcerns.length > 0 && (
          <li>Safety concerns: {triage.safetyConcerns.join(" ")}</li>
        )}
        {triage && <li>Suspected cause: {triage.suspectedCause}</li>}
      </ul>
    </>
  );
}

/** "review" decides it, "raise" can only make a decided one an emergency. */
type Mode = "review" | "raise" | "closed";

const modeOf = ({ status, reviewable }: ManagedRequestFieldsFragment): Mode => {
  if (status === "READY_FOR_DISPATCH") return "raise";

  return reviewable ? "review" : "closed";
};

/** The form as it is on screen: "ruled" is a review that cannot lower. */
type Shape = Mode | "ruled";

const shapeOf = (request: ManagedRequestFieldsFragment): Shape => {
  const mode = modeOf(request);
  const { status, safetyRules } = request;

  return mode === "review" && status === "EMERGENCY" && safetyRules.length > 0
    ? "ruled"
    : mode;
};

/** Why the form that was there is not there any more, or not as it was. */
function changedBecause(
  status: RequestStatus,
  shape: Shape,
  wasRuled: boolean,
  isByManager: boolean,
): string {
  if (status === "TRIAGING") {
    return "The tenant answered, and the request is being assessed again.";
  }
  if (status === "READY_FOR_DISPATCH") {
    return "It is ready for dispatch now, so you can only raise it to an emergency.";
  }

  if (status === "EMERGENCY") {
    if (shape === "ruled") {
      return "A safety rule made it an emergency, so its urgency cannot be lowered.";
    }
    // Only a rule's emergency leaves nothing to decide.
    if (shape !== "closed") return "It is an emergency now.";
    if (!wasRuled) {
      return "A safety rule made it an emergency, so there is nothing left to decide.";
    }

    // It was one before, so something else has ended what was to decide.
    return isByManager
      ? "A manager has decided it, so there is nothing left to decide."
      : "The AI assessment has finished, so there is nothing left to decide.";
  }

  return `Its status is now ${labelOf(STATUS_LABELS, status)}.`;
}

/**
 * The manager's own decision. The backend decides whether it is allowed; the
 * form only leaves out what it would refuse anyway.
 */
export function ReviewForm({
  request,
}: {
  request: ManagedRequestFieldsFragment;
}) {
  const { triage, status, safetyRules } = request;
  const [chosen, setChosen] = useState<Choice>({});
  const [errors, setErrors] = useState<Choice>({});
  const [failure, setFailure] = useState<{ message: string }>();
  const [isSaved, setIsSaved] = useState(false);
  // The updatedAt of the request that the question was asked about.
  const [askedAt, setAskedAt] = useState<string>();
  const formRef = useRef<HTMLFormElement>(null);
  const questionRef = useRef<HTMLDivElement>(null);
  const failureRef = useRef<HTMLDivElement>(null);
  const savedRef = useRef<HTMLDivElement>(null);
  const replacedRef = useRef<HTMLDivElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  const withdrawnRef = useRef<HTMLDivElement>(null);
  // What has the focus in here, or had it when a load took it away.
  const focusedRef = useRef<Element | null>(null);

  const mode = modeOf(request);
  const shape = shapeOf(request);
  const isRaising = mode === "raise";
  // The form that the manager has seen, to say why when a load replaces it.
  const [shownAs, setShownAs] = useState(shape);
  // A rule's emergency stays one.
  const isRuled = safetyRules.length > 0;
  // Raising keeps the category that the request has.
  const category =
    (isRaising ? request.category : undefined) ??
    chosen.category ??
    request.category ??
    triage?.category ??
    "";
  const urgency =
    isRaising || isRuled
      ? "EMERGENCY"
      : (chosen.urgency ?? request.urgency ?? triage?.urgency ?? "");
  const isLowering = status === "EMERGENCY" && urgency !== "EMERGENCY";
  // A new load can end what was asked about, or change what speaks against it.
  // Nothing is confirmed that was not shown: the question is taken back.
  const isWithdrawn =
    askedAt !== undefined && askedAt !== request.updatedAt && mode !== "closed";
  const isAsking = askedAt === request.updatedAt && (isLowering || isRaising);
  // Whether the form, when it was last there, was on a rule's emergency.
  const isRuledEmergency = status === "EMERGENCY" && isRuled;
  const [wasRuled, setWasRuled] = useState(isRuledEmergency);
  if (mode !== "closed" && wasRuled !== isRuledEmergency) {
    setWasRuled(isRuledEmergency);
  }
  const isByManager = request.activities.some(
    ({ type }) => type === "MANAGER_REVIEWED",
  );

  const review = useReviewRequest({
    onSaved: (saved) => {
      // What the manager's own save brings needs no explanation.
      setShownAs(shapeOf(saved));
      setChosen({});
      setIsSaved(true);
    },
    onError: (error) => {
      const { kind, fieldErrors, message } = toApiError(error);
      if (fieldErrors.category || fieldErrors.urgency) {
        setErrors({
          category: fieldErrors.category?.[0],
          urgency: fieldErrors.urgency?.[0],
        });

        return;
      }
      setFailure({
        message:
          kind === "request"
            ? `Your decision was not saved. ${message} The request is loaded again: check it before you decide.`
            : `We could not confirm that your decision was saved. ${message} Check the request before you try again.`,
      });
    },
  });

  useEffect(() => {
    if (isAsking) questionRef.current?.focus();
  }, [isAsking]);
  useEffect(() => {
    if (failure) failureRef.current?.focus();
  }, [failure]);
  useEffect(() => {
    if (isSaved) savedRef.current?.focus();
  }, [isSaved]);
  useEffect(() => {
    formRef.current
      ?.querySelector<HTMLElement>('[aria-invalid="true"]')
      ?.focus();
  }, [errors]);

  if (shownAs === "closed" && mode !== "closed") setShownAs(shape);
  const isReplaced = shownAs !== shape && !review.isPending;
  useEffect(() => {
    // Only when a load took away what had the focus: on to what says why.
    // Somebody who was only reading is left where they are.
    if (!focusedRef.current || document.activeElement !== document.body) return;
    if (isWithdrawn) withdrawnRef.current?.focus();
    else if (isReplaced) replacedRef.current?.focus();
  }, [shape, isWithdrawn, isReplaced]);

  const change = (choice: Choice) => {
    setChosen((current) => ({ ...current, ...choice }));
    setErrors({});
    setIsSaved(false);
    setAskedAt(undefined);
    setShownAs(shape);
  };
  const dismiss = (choice: Choice) => {
    change(choice);
    submitRef.current?.focus();
  };

  const send = () => {
    setAskedAt(undefined);
    setFailure(undefined);
    setIsSaved(false);
    review.mutate({
      requestId: request.id,
      category: category as MaintenanceCategory,
      urgency: urgency as Urgency,
      // An emergency that this form has not shown must not be lowered.
      seenUpdatedAt: request.updatedAt,
    });
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (review.isPending) return;
    setShownAs(shape);
    const missing: Choice = {
      ...(!category && { category: "Choose a category." }),
      ...(!urgency && { urgency: "Choose an urgency." }),
    };
    setErrors(missing);
    if (missing.category || missing.urgency) return;
    if (isLowering || isRaising) setAskedAt(request.updatedAt);
    else send();
  };

  if (
    mode === "closed" &&
    shownAs === "closed" &&
    !failure &&
    !isSaved &&
    !review.isPending
  ) {
    return null;
  }

  const options = (labels: Record<string, string>) => (
    <>
      <option value="">Choose</option>
      {Object.entries(labels).map(([value, label]) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </>
  );

  return (
    <div
      className="space-y-3"
      onFocus={(event) => {
        focusedRef.current = event.target;
      }}
      onBlur={(event) => {
        // Left by the manager, and not because the element went away.
        if (document.activeElement !== event.target) focusedRef.current = null;
      }}
    >
      <div ref={failureRef} role="alert" tabIndex={-1}>
        {failure && (
          <p className="rounded-lg border-2 border-red-700 bg-white p-4 font-semibold text-red-700">
            {failure.message}
          </p>
        )}
      </div>
      <div ref={savedRef} role="status" tabIndex={-1}>
        {isSaved && <p className="font-semibold">Your decision is saved.</p>}
      </div>
      <div ref={replacedRef} role="status" tabIndex={-1}>
        {isReplaced && (
          <p className="font-semibold">
            This request changed while you had it open.{" "}
            {changedBecause(status, shape, wasRuled, isByManager)}
          </p>
        )}
      </div>
      {mode !== "closed" && (
        <form
          ref={formRef}
          noValidate
          aria-label="Your decision"
          onSubmit={handleSubmit}
          className="space-y-4 rounded-lg border-2 border-slate-900 bg-white p-4"
        >
          <h2 className="font-semibold">Your decision</h2>
          {isRaising && (
            <p className="text-sm text-slate-600">
              This request is ready for dispatch. If it cannot wait, you can
              raise it to an emergency.
            </p>
          )}
          {status === "NEEDS_INFORMATION" && (
            <p className="text-sm text-slate-600">
              The tenant has not answered yet. You can decide without the
              answers.
            </p>
          )}
          {!isRaising && (
            <Field
              label="Category"
              hint={source(
                CATEGORY_LABELS,
                request.category,
                triage?.category,
                isByManager,
              )}
              error={errors.category}
            >
              <Select
                value={category}
                onChange={(event) => change({ category: event.target.value })}
              >
                {options(CATEGORY_LABELS)}
              </Select>
            </Field>
          )}
          {isRaising ? null : isRuled ? (
            <p>
              <span className="block text-sm font-medium">Urgency</span>
              Emergency. A safety rule raised this emergency, so its urgency
              cannot be lowered.
            </p>
          ) : (
            <Field
              label="Urgency"
              hint={source(
                URGENCY_LABELS,
                request.urgency,
                triage?.urgency,
                isByManager,
              )}
              error={errors.urgency}
            >
              <Select
                value={urgency}
                onChange={(event) => change({ urgency: event.target.value })}
              >
                {options(URGENCY_LABELS)}
              </Select>
            </Field>
          )}
          <div ref={withdrawnRef} role="status" tabIndex={-1}>
            {isWithdrawn && (
              <p className="font-semibold">
                This request changed while you were being asked, so nothing was
                sent. Check it, then decide again.
              </p>
            )}
          </div>
          <Button ref={submitRef} type="submit" disabled={review.isPending}>
            {review.isPending
              ? "Saving…"
              : isRaising
                ? "Raise to emergency"
                : "Save decision"}
          </Button>
          {isAsking && (
            <div
              ref={questionRef}
              role="group"
              aria-labelledby="confirm-title"
              tabIndex={-1}
              className="space-y-2 rounded-lg border-2 border-red-700 bg-red-50 p-4 text-red-900"
            >
              <h3 id="confirm-title" className="font-semibold">
                {isRaising
                  ? "Raise this request to an emergency?"
                  : `Lower this emergency to ${labelOf(URGENCY_LABELS, urgency)}?`}
              </h3>
              {isRaising ? (
                <p>The tenant will then see emergency safety advice.</p>
              ) : (
                <Report request={request} />
              )}
              <div className="flex flex-wrap gap-2">
                <Button onClick={send}>
                  {isRaising ? "Yes, raise it" : "Yes, lower it"}
                </Button>
                <Button
                  onClick={() =>
                    dismiss(isRaising ? {} : { urgency: "EMERGENCY" })
                  }
                >
                  {isRaising ? "Cancel" : "Keep it an emergency"}
                </Button>
              </div>
            </div>
          )}
        </form>
      )}
    </div>
  );
}
