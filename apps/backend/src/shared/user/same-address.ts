/**
 * Small letters, except for the Kelvin sign: it would become a plain k, and
 * two different addresses would be the same.
 */
const normalize = (address: string): string =>
  address.trim().replace(/[^\u212A]+/gu, (part) => part.toLowerCase());

/** The one rule for comparing email addresses. */
export const sameAddress = (one: string, other: string): boolean =>
  normalize(one) === normalize(other);
