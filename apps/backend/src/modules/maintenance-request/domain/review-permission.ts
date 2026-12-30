import { RequestStatus, Urgency, type ReviewReason } from "@prisma/client";

export interface ReviewState {
  status: RequestStatus;
  reviewReason: ReviewReason | null;
  safetyRules: string[];
}

export interface ReviewPermission {
  /** The request asks for a decision, or allows to correct one. */
  reviewable: boolean;
  /** What the manager may set. */
  urgencies: Urgency[];
}

/** A person may decide what the AI could not, and correct it. Nobody may lower a rule. */
export function reviewPermission({
  status,
  reviewReason,
  safetyRules,
}: ReviewState): ReviewPermission {
  const hasRule = safetyRules.length > 0;
  const reviewable =
    reviewReason !== null ||
    status === RequestStatus.NEEDS_INFORMATION ||
    (status === RequestStatus.EMERGENCY && !hasRule);
  if (reviewable) {
    return {
      reviewable,
      urgencies: hasRule ? [Urgency.EMERGENCY] : Object.values(Urgency),
    };
  }

  // A decided request can still turn out to be worse.
  return {
    reviewable,
    urgencies:
      status === RequestStatus.READY_FOR_DISPATCH ? [Urgency.EMERGENCY] : [],
  };
}
