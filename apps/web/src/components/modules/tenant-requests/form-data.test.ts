import { describe, expect, it } from "vitest";

import { emptyForm, toSubmission } from "./form-data";

const finished = {
  key: 0,
  startsAt: "2030-01-02T09:00",
  endsAt: "2030-01-02T11:00",
};
const halfTyped = { key: 1, startsAt: "", endsAt: "" };
const submit = (hazards: "FIRE"[]) =>
  toSubmission(
    { ...emptyForm(), hazards, visits: [finished, halfTyped] },
    "submission-1",
    "unit-1",
    (row) => row === 1,
  );

describe("a visit the browser reports no value for", () => {
  it("holds the other visits back, so that none is dropped silently", () => {
    expect(submit([])).toMatchObject({
      input: { visitWindows: [] },
      unfinishedRows: [1],
      visitsHeldBack: true,
    });
  });

  it("does not hold back a ticked danger", () => {
    expect(submit(["FIRE"]).input.visitWindows).toHaveLength(1);
  });
});
