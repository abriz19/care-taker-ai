# Authentication

Firebase owns credentials. Clients sign in with Firebase and send the ID token as `Authorization: Bearer <token>`. The backend verifies it and stores no passwords.

## In place

Backend:

- `FirebaseGuard` protects every operation unless it is `@Public()`.
- `TokenVerifier` checks signature, project, issuer and expiry. If Google's keys cannot be loaded it answers 503, not 401, so clients do not sign people out during an outage.
- `me` returns the stored user. `syncCurrentUser` creates or refreshes it.

Web:

- `/sign-in` signs in with email and password and sends password reset emails. There is no account creation yet.
- `useSession` and `useSignOut` (`components/modules/auth/use-session.ts`) are how components reach the session. The TanStack Query cache is cleared whenever the account changes, also from another tab.
- `getToken()` returns the ID token, or `null` when signed out.
- `AccountGate` (`components/modules/account`) calls `syncCurrentUser` once per page load and account, and sends people to the area of their role, below a header with the sign-out button. It is for orientation only: the backend decides who may see which data.

Mobile has no sign-in: `getToken()` still returns `null`.

## Roles

An account has one role: `TENANT` or `PROPERTY_MANAGER`. `null` means it is not linked yet, and web shows an explanation instead of data. A manager who also rents a home needs a second account.

## Set up Firebase

1. Create a Firebase project and register a web app in it.
2. Under Authentication, enable email/password sign-in. Keep self-registration and email enumeration protection switched on. A Firebase account alone gives no access.
3. Set `FIREBASE_PROJECT_ID` in `apps/backend/.env`. While it is empty, protected operations answer 503.
4. Set `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` and `NEXT_PUBLIC_FIREBASE_PROJECT_ID` in `apps/web/.env`: all three or none. Without them the app builds and `/sign-in` says that sign-in is not set up. They are public identifiers, inlined at build time.

`FIREBASE_PROJECT_ID` and `NEXT_PUBLIC_FIREBASE_PROJECT_ID` must name the same project, or the backend refuses every token.

## The first manager

Anybody can register any address, because self-registration is on and addresses are not verified. So never pick a uid by looking up an email address: it could belong to a stranger. Create the account yourself:

1. In the Firebase console, open Authentication, Users, Add user. Enter the person's email address and a long random password that you do not keep. Note the uid that is shown. If the address already exists, stop and find out who created it.
2. The person opens `/sign-in`, sets their own password with "Forgot password" and signs in once.
3. Run the script with the uid you noted. In a checkout: `yarn workspace backend manager:add --uid <uid>`. In the production container, which has no build step, from `apps/backend`: `node dist/scripts/manager-add --uid <uid>`.
4. The person reloads the page.

Demo accounts work the same way: add them in the console, note each uid, sign in once with each, then run `yarn workspace backend seed:demo --manager-uid <uid> --tenant-uid <uid>`. It is for local data only and refuses to run in production.

## Before production

- Verification does not detect a revoked or disabled account until its token expires, up to one hour. If that matters, add a revocation check.
- `email` is copied from the token and may be unverified. Do not grant access based on it.
