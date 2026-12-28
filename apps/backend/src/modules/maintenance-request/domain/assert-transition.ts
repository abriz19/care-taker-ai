import { ConflictException } from "@nestjs/common";
import type { RequestStatus } from "@prisma/client";

const ALLOWED: Record<RequestStatus, RequestStatus[]> = {
  SUBMITTED: ["EMERGENCY", "TRIAGING"],
  TRIAGING: ["NEEDS_INFORMATION", "EMERGENCY", "READY_FOR_DISPATCH"],
  NEEDS_INFORMATION: ["TRIAGING", "EMERGENCY", "READY_FOR_DISPATCH"],
  // Only while no safety rule has fired. Statuses alone cannot show that: the caller checks it.
  EMERGENCY: ["READY_FOR_DISPATCH"],
  // A manager's correction, or a danger that a tenant reports late.
  READY_FOR_DISPATCH: ["EMERGENCY"],
};

export function assertTransition(from: RequestStatus, to: RequestStatus): void {
  if (!ALLOWED[from].includes(to)) {
    throw new ConflictException(
      `A request cannot change from ${from} to ${to}.`,
    );
  }
}
