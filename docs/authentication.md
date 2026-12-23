# Authentication

Firebase owns credentials. Clients sign in with Firebase and send the ID token as `Authorization: Bearer <token>`. The backend verifies it and stores no passwords.

## In place

- `FirebaseGuard` protects every operation unless it is `@Public()`.
- `TokenVerifier` checks signature, project, issuer and expiry. If Google's keys cannot be loaded it answers 503, not 401, so clients do not sign people out during an outage.
- `me` returns the stored user. `syncCurrentUser` creates or refreshes it, and is called once after sign-in.
- Both clients send whatever `getToken()` returns. It returns `null` today, so they are signed out.

There are no sign-in screens, and no roles or permissions.

## To turn on sign-in

1. Create a Firebase project and enable a sign-in method.
2. Set `FIREBASE_PROJECT_ID` in `apps/backend/.env`. While it is empty, protected operations answer 503.
3. Add the Firebase client SDK and its public settings to each app's `env.ts` and `.env.example`.
4. Return the user's ID token from `apps/web/src/libs/api/get-token.ts` and `apps/mobile/src/config/get-token.ts`.
5. Build the sign-in screens, and call `syncCurrentUser` after sign-in.

## Before production

- Verification does not detect a revoked or disabled account until its token expires, up to one hour. If that matters, add a revocation check.
- `email` is copied from the token and may be unverified. Do not grant access based on it.
