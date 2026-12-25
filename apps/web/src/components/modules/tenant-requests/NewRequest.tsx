"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { EmergencyNotice } from "./EmergencyNotice";
import { EmergencyResult } from "./EmergencyResult";
import { LoadFailed } from "./LoadFailed";
import { RequestForm } from "./RequestForm";
import { SavedNotice } from "./SavedNotice";
import { useMyUnits, type SubmitAnswer } from "./use-tenant-requests";

export function NewRequest() {
  const units = useMyUnits();
  const router = useRouter();
  const queryClient = useQueryClient();
  // Here and not in the form, which goes away when the units change.
  const [emergency, setEmergency] = useState<
    (SubmitAnswer & { hasChanged: boolean }) | null
  >(null);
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
    const hasChanged = contentRef.current !== content;
    const isEmergency =
      request.status === "EMERGENCY" || request.safetyGuidance.length > 0;
    void queryClient.invalidateQueries({ queryKey: ["my-requests"] });

    if (isEmergency) {
      hasGuidance.current = true;
      // Who left the page, or is being taken to another request, is taken to
      // the guidance.
      if (isShown.current && !isOpening.current) {
        setEmergency({ ...answer, hasChanged });
      } else router.push(`/requests/${request.id}`);
    } else if (isShown.current && !hasGuidance.current) {
      // Nobody is moved away from what they entered since sending: it could be
      // a danger. After a late answer they may be editing again.
      if (hasChanged || isLate) setSaved(answer);
      else {
        isOpening.current = true;
        setOpeningId(request.id);
        router.replace(`/requests/${request.id}`);
      }
    }
  };

  if (emergency) {
    return (
      <EmergencyResult
        request={emergency.request}
        visitsHeldBack={emergency.visitsHeldBack}
        hasChanged={emergency.hasChanged}
      />
    );
  }

  return (
    <>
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
              <p>
                No home is linked to your account, so you cannot send a request
                here. Please contact your property manager.
              </p>
            ) : (
              <RequestForm
                units={units.data.myUnits}
                noticeRef={noticeRef}
                saved={saved}
                contentRef={contentRef}
                onAnswer={handleAnswer}
              />
            ))}
        </>
      )}
    </>
  );
}
