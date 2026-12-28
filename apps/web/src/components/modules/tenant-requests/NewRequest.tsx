"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import type { TenantRequestFieldsFragment } from "@abriz/types";

import { EmergencyNotice } from "./EmergencyNotice";
import { EmergencyResult } from "./EmergencyResult";
import { showOnScreen, useTakesLateEmergencies } from "./late-emergency";
import { LoadFailed } from "./LoadFailed";
import { RequestForm } from "./RequestForm";
import { SafetyGuidanceList } from "./SafetyGuidanceList";
import { SavedNotice } from "./SavedNotice";
import { useMyUnits, type SubmitAnswer } from "./use-tenant-requests";

export function NewRequest() {
  const units = useMyUnits();
  const router = useRouter();
  const queryClient = useQueryClient();
  // Here and not in the form, which goes away when the units change.
  // Every send of this form that was answered with an emergency, newest first.
  const [emergencies, setEmergencies] = useState<{
    answers: SubmitAnswer[];
    hasChanged: boolean;
  }>({ answers: [], hasChanged: false });
  // Of reports sent from a page that the tenant has left since.
  const [earlier, setEarlier] = useState<TenantRequestFieldsFragment[]>([]);
  const [saved, setSaved] = useState<SubmitAnswer>();
  const [openingId, setOpeningId] = useState<string>();
  const noticeRef = useRef<HTMLElement>(null);
  const openingRef = useRef<HTMLDivElement>(null);
  // What the form holds now, to compare with what an answered send held.
  const contentRef = useRef("");
  // Refs, because an answer can come after the page is gone.
  const isShown = useRef(false);
  const hasGuidance = useRef(false);
  const isOpening = useRef(false);
  const hasTyped = useRef(false);
  const hasEarlier = useRef(false);
  useTakesLateEmergencies((request) => {
    const isAtRisk =
      !isOpening.current &&
      (hasTyped.current || hasGuidance.current || hasEarlier.current);
    if (isAtRisk) {
      hasEarlier.current = true;
      setEarlier((current) => [request, ...current]);
    }

    return isAtRisk;
  });
  useEffect(() => {
    isShown.current = true;

    return () => {
      isShown.current = false;
    };
  }, []);

  useEffect(() => {
    if (!openingId) return;
    noticeRef.current?.scrollIntoView?.({ block: "start" });
    openingRef.current?.focus({ preventScroll: true });
  }, [openingId]);

  const handleAnswer = (answer: SubmitAnswer) => {
    const { request, content, isLate } = answer;
    const inForm = contentRef.current;
    const hasChanged = inForm !== content;
    const isEmergency =
      request.status === "EMERGENCY" || request.safetyGuidance.length > 0;
    void queryClient.invalidateQueries({ queryKey: ["my-requests"] });

    if (isEmergency) {
      hasGuidance.current = true;
      // Who left the page, or is being taken to another request, is taken to
      // the guidance, unless the screen they are on can show it.
      if (isShown.current && !isOpening.current) {
        setEmergencies((current) => {
          const answers = [answer, ...current.answers];

          return {
            answers,
            hasChanged: !answers.some((sent) => sent.content === inForm),
          };
        });
      } else if (isShown.current || !showOnScreen(request)) {
        router.push(`/requests/${request.id}`);
      }
    } else if (isShown.current && !hasGuidance.current) {
      // Nobody is moved away from what they entered since sending (it could be
      // a danger; after a late answer they may be editing again), or from the
      // guidance of an earlier report.
      if (hasChanged || isLate || hasEarlier.current) setSaved(answer);
      else {
        isOpening.current = true;
        setOpeningId(request.id);
        router.replace(`/requests/${request.id}`);
      }
    }
  };

  const { answers, hasChanged } = emergencies;
  if (answers.length > 0) {
    return (
      <EmergencyResult
        requests={[...answers.map(({ request }) => request), ...earlier]}
        visitsHeldBack={answers.some(({ visitsHeldBack }) => visitsHeldBack)}
        hasChanged={hasChanged}
      />
    );
  }

  return (
    <>
      {earlier.length > 0 && (
        <>
          <SafetyGuidanceList
            guidance={earlier.flatMap(({ safetyGuidance }) => safetyGuidance)}
            headingAs="h2"
          />
          <p className="font-semibold text-red-800">
            This is about a report you sent before, which is saved.
            {/* The form says itself what has reached us of a saved one. */}
            {!saved && " What is in the form below has not been sent."}
          </p>
        </>
      )}
      <Link href="/requests" className="underline">
        Back to your requests
      </Link>
      <h1 className="text-2xl font-semibold">Report a problem</h1>
      <EmergencyNotice ref={noticeRef} />
      {openingId ? (
        // Until the request's page is there, in place of a form that would lose
        // whatever is entered now.
        <div ref={openingRef} role="alert" tabIndex={-1}>
          <SavedNotice requestId={openingId} />
        </div>
      ) : (
        <>
          <p role="status">{!units.data && !units.error && "Loading…"}</p>
          <LoadFailed
            message={units.data ? undefined : units.error?.message}
            onRetry={() => void units.refetch()}
          />
          {units.data &&
            (units.data.myUnits.length === 0 ? (
              // An alert, as it can take the place of a form being filled in.
              <p role="alert">
                No home is linked to your account, so you cannot send a request
                here. Please contact your property manager.
              </p>
            ) : (
              <RequestForm
                units={units.data.myUnits}
                noticeRef={noticeRef}
                saved={saved}
                contentRef={contentRef}
                onTyped={() => {
                  hasTyped.current = true;
                }}
                onAnswer={handleAnswer}
                onRefused={() => void units.refetch()}
              />
            ))}
        </>
      )}
    </>
  );
}
