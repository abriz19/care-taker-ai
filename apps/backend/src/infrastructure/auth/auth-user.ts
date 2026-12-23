/** The identity a verified token proves. Not a database record. */
export interface AuthUser {
  firebaseUid: string;
  email?: string;
}
