# Authentication

Firebase owns credentials. Clients sign in with Firebase and send the ID token as `Authorization: Bearer <token>`. The backend verifies it and stores no passwords.

## In place

Backend:

- `FirebaseGuard` protects every operation unless it is `@Public()`.
- `TokenVerifier` checks signature, project, issuer and expiry. If Google's keys cannot be loaded it answers 503, not 401, so clients do not sign people out during an outage.
- `me` returns the stored user. `syncCurrentUser` creates or refreshes it.

Web:

- `/sign-in` signs in with email and password and sends password reset emails. It offers no account creation: tenants create theirs on `/invite`, from an invitation.
- `useSession` and `useSignOut` (`components/modules/auth/use-session.ts`) are how components reach the session. The TanStack Query cache is cleared whenever the account changes, also from another tab.
- `getToken()` returns the ID token, or `null` when signed out.
- `AccountGate` (`components/modules/account`) calls `syncCurrentUser` once per page load and account, and sends people to the area of their role, below a header with the sign-out button. It is for orientation only: the backend decides who may see which data.

Mobile has no sign-in: `getToken()` still returns `null`.

## Roles

An account has one role: `TENANT` or `PROPERTY_MANAGER`. `null` means it is not linked yet, and web shows an explanation instead of data. A manager who also rents a home needs a second account.

## Invite a tenant

A manager adds the property, the unit and the tenant under `/manage/properties`, creates an invitation link and sends it to the tenant. The app sends no email itself. Managers see and change only their own properties.

The link is `<web address>/invite#<token>`. The tenant opens it, creates an account or signs in, checks which account is shown and accepts. Accepting links the tenant record to that account and gives it the role `TENANT`, if it had none. A tenant can accept invitations for several homes with one account. A manager account is refused.

What the link is worth:

- Whoever opens it first and accepts gets access to the home. The email address of the tenant record is not compared, because Firebase addresses are not verified.
- It works once and for 7 days. A new link makes the earlier ones invalid, and so does ending the tenancy. A used, expired or replaced link gives no access, and the page does not say which of these it is.
- The backend stores only a hash of the token, so the link is shown once and cannot be looked up. If it is lost, create a new one.
- The token stands after the `#`, so the browser does not send it with the page address. Keep it out of logs, caches and browser storage, also in new code: an error of the API client quotes the request, and with it the token.

If accepting fails half way, the tenant stays on the page and accepts again. The account exists by then, and a repeat by the same account is safe.

If the wrong person used the link, end that tenancy, add the tenant again and send a new link. Ending a tenancy stops the access with the next request. The requests sent so far stay visible to the manager, also those of the wrong person.

## Set up Firebase

1. Create a Firebase project and register a web app in it.
2. Under Authentication, enable email/password sign-in. Keep self-registration and email enumeration protection switched on. A Firebase account alone gives no access.
3. Set `FIREBASE_PROJECT_ID` in `apps/backend/.env`. While it is empty, protected operations answer 503.
4. Set `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` and `NEXT_PUBLIC_FIREBASE_PROJECT_ID` in `apps/web/.env`: all three or none. Without them the app builds and `/sign-in` says that sign-in is not set up. They are public identifiers, inlined at build time.

`FIREBASE_PROJECT_ID` and `NEXT_PUBLIC_FIREBASE_PROJECT_ID` must name the same project, or the backend refuses every token.

## The first manager

There is no sign-up for managers: the operator creates the first one, and every other one, as described here.

Anybody can register any address, because self-registration is on and addresses are not verified. So never pick a uid by looking up an email address: it could belong to a stranger. Create the account yourself:

1. In the Firebase console, open Authentication, Users, Add user. Enter the person's email address and a long random password that you do not keep. Note the uid that is shown. If the address already exists, stop and find out who created it.
2. The person opens `/sign-in`, sets their own password with "Forgot password" and signs in once.
3. Run the script with the uid you noted. In a checkout: `yarn workspace backend manager:add --uid <uid>`. In the production container, which has no build step, from `apps/backend`: `node dist/scripts/manager-add --uid <uid>`.
4. The person reloads the page.

Demo accounts work the same way: add them in the console, note each uid, sign in once with each, then run `yarn workspace backend seed:demo --manager-uid <uid> --tenant-uid <uid>`. It is for local data only and refuses to run in production.

## Before production

- Verification does not detect a revoked or disabled account until its token expires, up to one hour. If that matters, add a revocation check.
- `email` is copied from the token and may be unverified. Do not grant access based on it.
- Somebody can register a tenant's email address before the tenant does. After the tenant has reset the password and accepted the invitation, the stranger's last ID token still works for up to an hour, and it is not known whether an email change started earlier survives the reset. Before real tenants are invited, check revocation, and accept invitations only from accounts with a confirmed email address: neither is built yet. They do not cover such an email change, so test with a Firebase test project whether it still works after the reset. If it does, invite no real tenants until that is closed, for example by refusing an account whose email address differs from the one it accepted with.
