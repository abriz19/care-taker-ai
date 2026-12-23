import { ConflictException, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";

import { safeQuery } from "./prisma-error";

const prismaError = (code: string) =>
  new Prisma.PrismaClientKnownRequestError("internal detail", {
    code,
    clientVersion: "test",
  });

describe("safeQuery", () => {
  it("returns the result", async () => {
    await expect(safeQuery(() => Promise.resolve(1))).resolves.toBe(1);
  });

  it("reports a unique violation as a conflict with the given message", async () => {
    const query = safeQuery(() => Promise.reject(prismaError("P2002")), {
      unique: "Already there.",
    });

    await expect(query).rejects.toBeInstanceOf(ConflictException);
    await expect(query).rejects.toMatchObject({ message: "Already there." });
  });

  it("reports a missing record as not found", async () => {
    await expect(
      safeQuery(() => Promise.reject(prismaError("P2025"))),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it("leaves unknown errors unchanged", async () => {
    const error = new Error("boom");

    await expect(safeQuery(() => Promise.reject(error))).rejects.toBe(error);
  });
});
