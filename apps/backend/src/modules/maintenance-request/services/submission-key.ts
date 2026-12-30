import { createHash } from "node:crypto";

import type { SubmitMaintenanceRequestPayload } from "../commands/impl/submit-maintenance-request.command";

/**
 * The stored submission id: a UUID made from the form's id and everything the
 * tenant sent. The same form gives the same key. Changed content gives another
 * one, so the safety rules see it as a new request.
 */
export function submissionKey(
  payload: SubmitMaintenanceRequestPayload,
): string {
  // JSON with a fixed order: two different contents never give the same text.
  const content = JSON.stringify({
    submissionId: payload.submissionId.toLowerCase(),
    unitId: payload.unitId.toLowerCase(),
    description: payload.description,
    // Left out when there are none, so that the keys from before photos stay the same.
    photoUploadIds:
      payload.photoUploadIds.length > 0
        ? payload.photoUploadIds.map((id) => id.toLowerCase())
        : undefined,
    reportedHazards: [...payload.reportedHazards].sort(),
    visitWindows: payload.visitWindows
      .map(({ startsAt, endsAt }) => [startsAt.getTime(), endsAt.getTime()])
      .sort(
        ([startA = 0, endA = 0], [startB = 0, endB = 0]) =>
          startA - startB || endA - endB,
      ),
    permissionToEnter: payload.permissionToEnter,
    accessInstructions: payload.accessInstructions ?? null,
    contactName: payload.contactName,
    contactPhone: payload.contactPhone,
    contactEmail: payload.contactEmail ?? null,
    // A field that is added to the form has to be added here too.
  } satisfies Record<keyof SubmitMaintenanceRequestPayload, unknown>);

  const bytes = createHash("sha256").update(content).digest().subarray(0, 16);
  // Version 8 is the UUID version for ids an application derives itself.
  bytes.writeUInt8((bytes.readUInt8(6) & 0x0f) | 0x80, 6);
  bytes.writeUInt8((bytes.readUInt8(8) & 0x3f) | 0x80, 8);

  return bytes
    .toString("hex")
    .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}
