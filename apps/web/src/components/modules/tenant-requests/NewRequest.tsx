"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { EmergencyNotice } from "./EmergencyNotice";
import { EmergencyResult } from "./EmergencyResult";
import { LoadFailed } from "./LoadFailed";
import { RequestForm } from "./RequestForm";
import { useMyUnits, type SubmitAnswer } from "./use-tenant-requests";

export function NewRequest() {
  const units = useMyUnits();
  const router = useRouter();
  const queryClient = useQueryClient();
  // Here and not in the form, which goes away when the units change.
  const [emergency, setEmergency] = useState<SubmitAnswer | null>(null);
  const noticeRef = useRef<HTMLElement>(null);
  // Refs, because an answer can come after the page is gone.
  const isShown = useRef(false);
  const hasGuidance = useRef(false);
  useEffect(() => {
    isShown.current = true;

    return () => {
      isShown.current = false;
    };
  }, []);

  const handleAnswer = (answer: SubmitAnswer) => {
    const { request, isLate } = answer;
    const isEmergency =
      request.status === "EMERGENCY" || request.safetyGuidance.length > 0;
    void queryClient.invalidateQueries({ queryKey: ["my-requests"] });

    if (isEmergency) {
      hasGuidance.current = true;
      // Who left the page is taken to the guidance.
      if (isShown.current) setEmergency(answer);
      else router.push(`/requests/${request.id}`);
    } else if (!isLate && isShown.current && !hasGuidance.current) {
      router.replace(`/requests/${request.id}`);
    }
  };

  if (emergency) {
    return (
      <EmergencyResult
        request={emergency.request}
        visitsHeldBack={emergency.visitsHeldBack}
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
            onAnswer={handleAnswer}
          />
        ))}
    </>
  );
}
