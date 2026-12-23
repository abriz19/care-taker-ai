import { NotFoundException } from "@nestjs/common";

import type { PrismaService } from "@infrastructure/prisma";
import { FindCurrentUserQuery } from "../impl/find-current-user.query";
import { FindCurrentUserHandler } from "./find-current-user.handler";

describe("FindCurrentUserHandler", () => {
  const query = new FindCurrentUserQuery({ firebaseUid: "uid-1" });
  const findUnique = jest.fn();
  const handler = new FindCurrentUserHandler({
    user: { findUnique },
  } as unknown as PrismaService);

  it("looks the user up by the uid in the token", async () => {
    findUnique.mockResolvedValue({ id: "user-1" });

    await expect(handler.execute(query)).resolves.toEqual({ id: "user-1" });
    expect(findUnique).toHaveBeenCalledWith({
      where: { firebaseUid: "uid-1" },
    });
  });

  it("is not found before the first sync", async () => {
    findUnique.mockResolvedValue(null);

    await expect(handler.execute(query)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
