import { RequestStatus, Urgency } from "@prisma/client";

import { reviewPermission, type ReviewPermission } from "./review-permission";

const { ROUTINE, URGENT, EMERGENCY } = Urgency;
const ANY = [EMERGENCY, URGENT, ROUTINE];
const RULES = ["FIRE_OR_SMOKE"];

describe("reviewPermission", () => {
  const expected: Record<RequestStatus, ReviewPermission> = {
    SUBMITTED: { reviewable: false, urgencies: [] },
    TRIAGING: { reviewable: false, urgencies: [] },
    NEEDS_INFORMATION: { reviewable: true, urgencies: ANY },
    READY_FOR_DISPATCH: { reviewable: false, urgencies: [EMERGENCY] },
    EMERGENCY: { reviewable: true, urgencies: ANY },
  };

  it.each(Object.values(RequestStatus))(
    "knows %s without a reason or a rule",
    (status) => {
      expect(
        reviewPermission({ status, reviewReason: null, safetyRules: [] }),
      ).toEqual(expected[status]);
    },
  );

  it.each<RequestStatus>(["TRIAGING", "EMERGENCY"])(
    "lets a manager decide %s when the AI has no result",
    (status) => {
      expect(
        reviewPermission({
          status,
          reviewReason: "AI_UNAVAILABLE",
          safetyRules: [],
        }),
      ).toEqual({ reviewable: true, urgencies: ANY });
    },
  );

  it("never lowers an emergency of a rule", () => {
    const state = { status: RequestStatus.EMERGENCY, safetyRules: RULES };

    expect(
      reviewPermission({ ...state, reviewReason: "AI_UNAVAILABLE" }),
    ).toEqual({ reviewable: true, urgencies: [EMERGENCY] });
    expect(reviewPermission({ ...state, reviewReason: null })).toEqual({
      reviewable: false,
      urgencies: [],
    });
  });
});
