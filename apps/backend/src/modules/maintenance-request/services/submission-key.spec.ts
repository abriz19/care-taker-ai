import { SafetyHazard } from "@prisma/client";

import type { SubmitMaintenanceRequestPayload } from "../commands/impl/submit-maintenance-request.command";
import { submissionKey } from "./submission-key";

const visit = (start: string, end: string) => ({
  startsAt: new Date(start),
  endsAt: new Date(end),
});
const morning = visit("2030-01-01T09:00:00Z", "2030-01-01T11:00:00Z");
const evening = visit("2030-01-01T18:00:00Z", "2030-01-01T20:00:00Z");

const form: SubmitMaintenanceRequestPayload = {
  submissionId: "3f0f5f0e-6c3b-4f0e-9d39-0d6a5b1f7a11",
  unitId: "8d1f8b8a-93a5-4d6b-8a51-0f2f3a9c1b22",
  description: "The kitchen tap drips.",
  photoUploadIds: [],
  reportedHazards: [SafetyHazard.FIRE, SafetyHazard.GAS_LEAK],
  visitWindows: [morning, evening],
  permissionToEnter: true,
  accessInstructions: null,
  contactName: "Test Tenant",
  contactPhone: "555 0100",
};

const PHOTO = "5b8f3c52-0c0a-4a53-9b0e-2f1f6c7d8e90";
const OTHER_PHOTO = "c1d2e3f4-0c0a-4a53-9b0e-2f1f6c7d8e91";

describe("submissionKey", () => {
  it("is still the key that was stored before there were photos", () => {
    expect(submissionKey(form)).toBe("11d0292c-d4a1-8e84-8a93-e2c6b11bc492");
  });

  it("depends on the photos and their order, not on the case of their ids", () => {
    const keyOf = (...photoUploadIds: string[]) =>
      submissionKey({ ...form, photoUploadIds });

    expect(
      new Set([
        keyOf(),
        keyOf(PHOTO),
        keyOf(PHOTO, OTHER_PHOTO),
        keyOf(OTHER_PHOTO, PHOTO),
      ]).size,
    ).toBe(4);
    expect(keyOf(PHOTO.toUpperCase())).toBe(keyOf(PHOTO));
  });

  it("is a UUID and not the form's id", () => {
    expect(submissionKey(form)).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(submissionKey(form)).not.toBe(form.submissionId);
  });

  it.each<[string, Partial<SubmitMaintenanceRequestPayload>]>([
    ["hazards in another order", { reportedHazards: ["GAS_LEAK", "FIRE"] }],
    ["visits in another order", { visitWindows: [evening, morning] }],
    [
      "the same instants in another time zone",
      {
        visitWindows: [
          visit("2030-01-01T10:00:00+01:00", "2030-01-01T06:00:00-05:00"),
          evening,
        ],
      },
    ],
    [
      "ids in upper case",
      {
        submissionId: form.submissionId.toUpperCase(),
        unitId: form.unitId.toUpperCase(),
      },
    ],
    [
      "optional fields missing instead of null, and the reverse",
      { accessInstructions: undefined, contactEmail: null },
    ],
  ])("is the same for %s", (_case, change) => {
    expect(submissionKey({ ...form, ...change })).toBe(submissionKey(form));
  });

  it.each<[string, Partial<SubmitMaintenanceRequestPayload>]>([
    ["submissionId", { submissionId: form.unitId }],
    ["unitId", { unitId: form.submissionId }],
    ["description", { description: "I smell gas." }],
    ["reportedHazards", { reportedHazards: ["FIRE"] }],
    ["visitWindows", { visitWindows: [morning] }],
    ["permissionToEnter", { permissionToEnter: false }],
    ["accessInstructions", { accessInstructions: "Ring twice." }],
    ["contactName", { contactName: "Other Tenant" }],
    ["contactPhone", { contactPhone: "555 0101" }],
    ["contactEmail", { contactEmail: "tenant@example.test" }],
  ])("changes with %s", (_field, change) => {
    expect(submissionKey({ ...form, ...change })).not.toBe(submissionKey(form));
  });

  it("keeps text apart that moves from one field to the next", () => {
    expect(
      submissionKey({ ...form, contactName: 'A","contactPhone":"1' }),
    ).not.toBe(submissionKey({ ...form, contactName: "A", contactPhone: "1" }));
    expect(
      submissionKey({ ...form, contactName: "Ann 5", contactPhone: "55501" }),
    ).not.toBe(
      submissionKey({ ...form, contactName: "Ann ", contactPhone: "555501" }),
    );
  });
});
