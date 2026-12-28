/** Spaces, zero-width characters and the like, and nothing else. */
const BLANK = /^[\s\p{Default_Ignorable_Code_Point}\u2800]*$/u;

/** Invisible characters inside a text stay: names and emoji need them. */
export const trimText = (text: string): string =>
  BLANK.test(text) ? "" : text.trim();

/** No control characters except tab and line breaks, and no half surrogate pair. */
export const ALLOWED_TEXT = /^(?:[^\p{Cc}\p{Surrogate}]|[\t\n\r])*$/u;
