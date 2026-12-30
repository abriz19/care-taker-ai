import { applyDecorators } from "@nestjs/common";
import { Transform } from "class-transformer";
import { Length, Matches } from "class-validator";

/** Spaces, zero-width characters and the like, and nothing else. */
const BLANK = /^[\s\p{Default_Ignorable_Code_Point}\u2800]*$/u;

/** Invisible characters inside a text stay: names and emoji need them. */
const trim = (text: string): string => (BLANK.test(text) ? "" : text.trim());

/** No control characters except tab and line breaks, and no half surrogate pair. */
const ALLOWED = /^(?:[^\p{Cc}\p{Surrogate}]|[\t\n\r])*$/u;

/** Text whose length counts after trimming. */
export const TrimmedText = (min: number, max: number) =>
  applyDecorators(
    Transform(({ value }: { value: unknown }) =>
      typeof value === "string" ? trim(value) : value,
    ),
    Length(min, max),
    Matches(ALLOWED, {
      message: "$property contains characters that are not allowed",
    }),
  );
