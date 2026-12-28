import { applyDecorators } from "@nestjs/common";
import { Transform } from "class-transformer";
import { Length, Matches } from "class-validator";

import { ALLOWED_TEXT, trimText } from "../../services/tenant-text";

/** Text whose length counts after trimming. */
export const TrimmedText = (min: number, max: number) =>
  applyDecorators(
    Transform(({ value }: { value: unknown }) =>
      typeof value === "string" ? trimText(value) : value,
    ),
    Length(min, max),
    Matches(ALLOWED_TEXT, {
      message: "$property contains characters that are not allowed",
    }),
  );
