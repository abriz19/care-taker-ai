/**
 * Whether the tenant has gone back into the form since sending: an answer must
 * then be announced without taking the focus out of the field.
 */
export function isTypingAgain(
  sentFrom: Element | null,
  isChanged: boolean,
): boolean {
  const focused = document.activeElement;

  return (
    focused !== null &&
    focused.matches("input, textarea, select") &&
    (focused !== sentFrom || isChanged)
  );
}
