import { ConflictException, Logger, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";

import { safeWrite } from "./safe-write";

const SECRET = "Failing row contains (tenant@example.test)";
const known = (code: string) =>
  new Prisma.PrismaClientKnownRequestError(SECRET, {
    code,
    clientVersion: "test",
  });

describe("safeWrite", () => {
  const log = jest.spyOn(Logger.prototype, "error").mockImplementation();
  afterEach(() => log.mockClear());

  it("keeps an answer meant for the client", async () => {
    const answer = new ConflictException("Already there.");

    await expect(safeWrite(() => Promise.reject(answer))).rejects.toBe(answer);
    expect(log).not.toHaveBeenCalled();
  });

  it("words a missing record as asked", async () => {
    await expect(
      safeWrite(() => Promise.reject(known("P2025")), {
        notFound: "Unit not found.",
      }),
    ).rejects.toEqual(new NotFoundException("Unit not found."));
  });

  it.each([
    ["a database error", known("P2010"), "P2010"],
    ["any other error", new Error(SECRET), undefined],
  ])("hides the text of %s, also in the log", async (_case, error, code) => {
    const thrown: unknown = await safeWrite(() => Promise.reject(error)).catch(
      (reason: unknown) => reason,
    );

    expect(thrown).toMatchObject({ status: 500 });
    expect((thrown as Error).stack).not.toContain(SECRET);
    expect(log.mock.calls).toEqual([
      [
        {
          message: "Could not store a change of a property or tenant",
          error: error.name,
          code,
        },
      ],
    ]);
  });
});
