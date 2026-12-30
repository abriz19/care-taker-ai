import "reflect-metadata";

import { ValidationPipe } from "@nestjs/common";

import { VALIDATION_OPTIONS } from "@infrastructure/validation";
import { SubmitMaintenanceRequestInput } from "./submit-maintenance-request.input";

const visit = {
  startsAt: new Date("2030-01-01T09:00:00.000Z"),
  endsAt: new Date("2030-01-01T11:00:00.000Z"),
};
const valid = {
  submissionId: "3f0f5f0e-6c3b-4f0e-9d39-0d6a5b1f7a11",
  unitId: "8d1f8b8a-93a5-4d6b-8a51-0f2f3a9c1b22",
  description: "The kitchen tap drips.",
  photoUploadIds: [],
  reportedHazards: [],
  visitWindows: [visit],
  permissionToEnter: true,
  accessInstructions: "Ring twice.",
  contactName: "Test Tenant",
  contactPhone: "+1 (555) 010-0100",
  contactEmail: "tenant@example.test",
};

describe("SubmitMaintenanceRequestInput", () => {
  const pipe = new ValidationPipe(VALIDATION_OPTIONS);
  const validate = (change: object) =>
    pipe.transform(
      { ...valid, ...change },
      { type: "body", metatype: SubmitMaintenanceRequestInput },
    ) as Promise<SubmitMaintenanceRequestInput>;

  it("trims text before checking its length", async () => {
    await expect(validate({ description: "  Fire \n" })).resolves.toMatchObject(
      { description: "Fire" },
    );
    await expect(validate({ description: "  ab  " })).rejects.toMatchObject({
      status: 422,
    });
  });

  it.each([
    "\u200B\u200B\u200B",
    " \u2060 \uFEFF\u00AD ",
    "\u3164\u2800\u202E",
  ])("counts text of invisible characters as blank (%#)", async (text) => {
    for (const field of ["description", "contactName"]) {
      await expect(validate({ [field]: text })).rejects.toMatchObject({
        response: { errors: { [field]: expect.any(Array) as unknown } },
      });
    }
    await expect(validate({ accessInstructions: text })).resolves.toMatchObject(
      { accessInstructions: "" },
    );
  });

  it("keeps tabs and line breaks", async () => {
    const description = "The tap drips.\r\n\tSince Monday.\nBadly.";

    await expect(validate({ description })).resolves.toMatchObject({
      description,
    });
  });

  it("keeps invisible characters inside a text", async () => {
    // A zero-width non-joiner in a name, a zero-width joiner in an emoji.
    const text = "\u0646\u06CC\u200C\u0645\u0627 \u{1F469}\u200D\u{1F527}";

    await expect(
      validate({ description: text, contactName: text }),
    ).resolves.toMatchObject({ description: text, contactName: text });
  });

  it("keeps the dates of a visit", async () => {
    await expect(validate({})).resolves.toMatchObject({
      visitWindows: [visit],
    });
  });

  it("leaves an empty list of visits to the handler", async () => {
    await expect(validate({ visitWindows: [] })).resolves.toMatchObject({
      visitWindows: [],
    });
  });

  it("accepts missing optional fields", async () => {
    await expect(
      validate({ accessInstructions: null, contactEmail: undefined }),
    ).resolves.toMatchObject({ accessInstructions: null });
  });

  it.each([
    ["submissionId", { submissionId: "1" }],
    ["unitId", { unitId: "1" }],
    ["description", { description: "a".repeat(2001) }],
    ["description", { description: "Gas\0 smell" }],
    ["description", { description: "Gas\u001B[31m smell" }],
    ["accessInstructions", { accessInstructions: "\0\0" }],
    ["accessInstructions", { accessInstructions: "Ring\u0007 twice" }],
    ["contactName", { contactName: "Test\u0085Tenant" }],
    ["description", { description: "Gas \uD800 smell" }],
    ["reportedHazards", { reportedHazards: ["FIRE", "FIRE"] }],
    ["visitWindows", { visitWindows: Array(6).fill(visit) }],
    [
      "visitWindows.0.startsAt",
      { visitWindows: [{ ...visit, startsAt: new Date("no date") }] },
    ],
    ["accessInstructions", { accessInstructions: "a".repeat(501) }],
    ["contactName", { contactName: "   " }],
    ["contactName", { contactName: "a".repeat(101) }],
    ["contactPhone", { contactPhone: " 555 " }],
    ["contactPhone", { contactPhone: "call me" }],
    ["contactEmail", { contactEmail: "tenant" }],
  ])("refuses a wrong %s", async (field, change) => {
    await expect(validate(change)).rejects.toMatchObject({
      status: 422,
      response: { errors: { [field]: expect.any(Array) as unknown } },
    });
  });
});
