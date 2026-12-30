"use client";

import { useRouter } from "next/navigation";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";

import { toApiError } from "@abriz/shared";
import type { RequestStatus, TenantRequestFieldsFragment } from "@abriz/types";

import { Button } from "~/components/ui/Button";
import { Field } from "~/components/ui/Field";
import { Textarea } from "~/components/ui/Textarea";
import { EmergencyNotice } from "./EmergencyNotice";
import { showOnScreen } from "./late-emergency";
import { isTypingAgain } from "./typing";
import { useAnswerClarifications } from "./use-tenant-requests";

type Question = TenantRequestFieldsFragment["openQuestions"][number];
type ById = Record<string, string>;

const MAX_LENGTH = 500;
// What the backend takes at all. Up to here it reads a text for dangers, also
// one that is too long to be saved.
const MAX_INPUT_LENGTH = 2000;
const YES_NO = [
  { value: "YES", label: "Yes" },
  { value: "NO", label: "No" },
  { value: "NOT_SURE", label: "Not sure" },
];
const UNCONFIRMED =
  "We could not confirm that your answers were sent. Sending the same answers again is safe.";
const CHANGED =
  "Your answers were not saved, because the questions have changed. Please check them and send again.";
const ANSWER_FIELD = /^answers\.(\d+)\.answer$/;

/** The backend decides what is wrong with an answer; this only words it. */
function wording(question: Question, answer: string, message: string): string {
  if (question.kind === "YES_NO") return "Choose Yes, No or Not sure.";
  if (!answer.trim()) return "Answer this question.";

  return answer.trim().length > MAX_LENGTH
    ? `Use at most ${MAX_LENGTH} characters.`
    : message;
}

const isSameSet = (held: Question[], open: Question[]) =>
  held.length === open.length &&
  held.every(({ id }) => open.some((question) => question.id === id));

function YesNo({
  question,
  value,
  error,
  onChange,
}: {
  question: Question;
  value: string | undefined;
  error: string | undefined;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const errorId = error ? `${id}-error` : undefined;

  return (
    <fieldset aria-describedby={errorId} className="space-y-1">
      <legend className="text-sm font-medium">{question.question}</legend>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        {YES_NO.map((choice) => (
          <label key={choice.value} className="flex items-center gap-2 py-1">
            <input
              type="radio"
              name={question.id}
              value={choice.value}
              required
              checked={value === choice.value}
              aria-invalid={errorId ? true : undefined}
              aria-describedby={errorId}
              className="size-4 accent-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
              onChange={() => onChange(choice.value)}
            />
            {choice.label}
          </label>
        ))}
      </div>
      {errorId && (
        <p id={errorId} className="text-sm text-red-700">
          {error}
        </p>
      )}
    </fieldset>
  );
}

/**
 * The questions of a request that needs information. It is sent as it is: the
 * backend reads every answer for dangers, also next to missing ones, so nothing
 * here may hold the sending back.
 */
export function QuestionForm({
  requestId,
  status,
  openQuestions,
  onRefused,
}: {
  requestId: string;
  status: RequestStatus;
  openQuestions: Question[];
  /** The request is not what this form was made for, so load it again. */
  onRefused: () => void;
}) {
  const router = useRouter();
  const [values, setValues] = useState<ById>({});
  // The questions that the tenant started to answer: a new state of the request
  // must not take away what was typed.
  const [held, setHeld] = useState<Question[]>();
  const [errors, setErrors] = useState<ById>({});
  const [failure, setFailure] = useState<{ message: string }>();
  const [sent, setSent] = useState<{
    isChanged: boolean;
    isEmergency: boolean;
  }>();
  const formRef = useRef<HTMLFormElement>(null);
  const failureRef = useRef<HTMLDivElement>(null);
  const sentRef = useRef<HTMLDivElement>(null);
  // Errors are also cleared while the tenant answers, which must not move them.
  const hasNewErrors = useRef(false);
  // Answers can come after the next change, or after the page is gone.
  const valuesRef = useRef(values);
  const isShown = useRef(false);
  const sendRef = useRef<{ from: Element | null; values: ById }>({
    from: null,
    values: {},
  });
  useLayoutEffect(() => {
    valuesRef.current = values;
  }, [values]);
  useEffect(() => {
    isShown.current = true;

    return () => {
      isShown.current = false;
    };
  }, []);

  const questions = held ?? openQuestions;
  // What was sent makes its own questions go away, which needs no words.
  const isReplaced =
    held !== undefined &&
    !isSameSet(held, openQuestions) &&
    (status === "NEEDS_INFORMATION" || !sent);

  const isTyping = () => {
    const { from, values: atSend } = sendRef.current;

    return isTypingAgain(from, valuesRef.current !== atSend);
  };

  const submit = useAnswerClarifications(requestId, {
    onAnswer: (request, answers) => {
      if (!isShown.current) {
        if (request.status === "EMERGENCY" && !showOnScreen(request)) {
          router.push(`/requests/${request.id}`);
        }

        return;
      }
      const isChanged = answers.some(
        ({ clarificationId, answer }) =>
          (valuesRef.current[clarificationId] ?? answer) !== answer,
      );
      setErrors({});
      setFailure(undefined);
      // The answer to an earlier send must not take an emergency back. Whether
      // something is still unsent is as of the latest answer.
      setSent((current) => ({
        isChanged,
        isEmergency:
          current?.isEmergency === true || request.status === "EMERGENCY",
      }));
      if (!isChanged) {
        setValues({});
        setHeld(undefined);
      }
    },
    onError: (error, answers) => {
      const { kind, fieldErrors, message } = toApiError(error);
      const fields = Object.entries(fieldErrors);
      if (fields.length > 0) {
        const atQuestions: ById = {};
        for (const [field, [first = message]] of fields) {
          const [, index] = ANSWER_FIELD.exec(field) ?? [];
          const answer = answers[Number(index)];
          const question = questions.find(
            ({ id }) => id === answer?.clarificationId,
          );
          if (answer && question) {
            atQuestions[question.id] = wording(question, answer.answer, first);
          }
        }
        // Anything else means that these are no longer the open questions.
        if (Object.keys(atQuestions).length === fields.length) {
          hasNewErrors.current = true;
          setErrors(atQuestions);
        } else {
          setFailure({ message: CHANGED });
          setHeld(undefined);
          onRefused();
        }
      } else if (kind === "network" || kind === "server") {
        setFailure({ message: `${UNCONFIRMED} ${message}` });
      } else {
        setFailure({ message: `Your answers were not saved. ${message}` });
        onRefused();
      }
    },
  });

  useEffect(() => {
    if (failure && !isTyping()) failureRef.current?.focus();
  }, [failure]);
  useEffect(() => {
    const isNew = hasNewErrors.current;
    hasNewErrors.current = false;
    if (isNew && !isTyping()) {
      formRef.current
        ?.querySelector<HTMLElement>('[aria-invalid="true"]')
        ?.focus();
    }
  }, [errors]);
  useEffect(() => {
    // With an emergency the guidance takes the focus.
    if (sent && !sent.isEmergency && !isTyping()) sentRef.current?.focus();
  }, [sent]);

  const set = (id: string, value: string) => {
    setHeld((current) => current ?? questions);
    setValues((current) => ({ ...current, [id]: value }));
    setErrors(({ [id]: _cleared, ...rest }) => rest);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submit.isPending) return;
    sendRef.current = { from: document.activeElement, values };
    setErrors({});
    setFailure(undefined);
    setSent(undefined);
    submit.mutate(
      questions.map(({ id }) => ({
        clarificationId: id,
        answer: values[id] ?? "",
      })),
    );
  };

  if (questions.length === 0 && !sent && !failure && !submit.isPending) {
    return null;
  }

  return (
    <div className="space-y-4">
      <div ref={failureRef} role="alert" tabIndex={-1}>
        {failure && (
          <p className="rounded-lg border-2 border-red-700 bg-white p-4 font-semibold text-red-700">
            {failure.message}
          </p>
        )}
      </div>
      <div ref={sentRef} role="status" tabIndex={-1}>
        {sent && (
          <p className="font-semibold">
            {sent.isEmergency
              ? "Your request is marked as an emergency."
              : "Your answers are saved."}
            {sent.isChanged &&
              " What you changed after pressing Send has not reached anybody yet. If you added a danger, press “Send answers” again to report it."}
          </p>
        )}
      </div>
      {questions.length > 0 && (
        // noValidate: the browser must not hold back a report of a danger.
        <form
          ref={formRef}
          noValidate
          tabIndex={-1}
          aria-label="Questions about your request"
          onSubmit={handleSubmit}
          className="space-y-5 rounded-lg border-2 border-slate-900 bg-white p-4"
        >
          <h2 className="text-lg font-semibold">
            Please answer these questions
          </h2>
          <EmergencyNotice />
          {/* There before the text is, so that screen readers announce it. */}
          <div role="status">
            {isReplaced && (
              <p className="font-semibold">
                Your request changed while you were typing, and these questions
                are no longer open. What you typed is still here.
              </p>
            )}
          </div>
          {isReplaced && status === "NEEDS_INFORMATION" && (
            <Button
              onClick={() => {
                setHeld(undefined);
                // The button goes away, and would take the focus with it.
                formRef.current?.focus();
              }}
            >
              Show the new questions
            </Button>
          )}
          <p className="text-sm text-slate-600">
            All questions need an answer.
          </p>
          {questions.map((question) =>
            question.kind === "YES_NO" ? (
              <YesNo
                key={question.id}
                question={question}
                value={values[question.id]}
                error={errors[question.id]}
                onChange={(value) => set(question.id, value)}
              />
            ) : (
              <Field
                key={question.id}
                label={question.question}
                hint={`Up to ${MAX_LENGTH} characters.`}
                error={errors[question.id]}
              >
                <Textarea
                  name={question.id}
                  rows={3}
                  required
                  maxLength={MAX_INPUT_LENGTH}
                  value={values[question.id] ?? ""}
                  onChange={(event) => set(question.id, event.target.value)}
                />
              </Field>
            ),
          )}
          <Button type="submit" className="w-full" disabled={submit.isPending}>
            {submit.isPending ? "Sending…" : "Send answers"}
          </Button>
        </form>
      )}
    </div>
  );
}
