import {
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";

import { toErrorResponse } from "./exception-response";

describe("toErrorResponse", () => {
  it("exposes the message and code of an HTTP exception", () => {
    expect(toErrorResponse(new NotFoundException("No such user."))).toEqual({
      code: "NOT_FOUND",
      statusCode: 404,
      message: "No such user.",
    });
  });

  it("keeps field errors", () => {
    const errors = { name: ["name is required"] };

    expect(
      toErrorResponse(
        new UnprocessableEntityException({ message: "Invalid", errors }),
      ),
    ).toMatchObject({ statusCode: 422, message: "Invalid", errors });
  });

  it("hides the detail of unexpected errors", () => {
    const response = toErrorResponse(new Error("password=secret"));

    expect(response.statusCode).toBe(500);
    expect(response.message).not.toContain("secret");
  });
});
