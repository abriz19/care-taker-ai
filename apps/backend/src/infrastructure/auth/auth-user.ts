/** The identity a verified token proves. Not a database record. */
export interface AuthUser {
  firebaseUid: string;
  email?: string;
  /** Missing counts as not confirmed. */
  emailVerified?: boolean;
  /** When the person signed in. A refreshed token keeps it. */
  signedInAt?: Date;
}
