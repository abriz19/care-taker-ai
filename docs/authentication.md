# Authentication

Firebase owns credentials. Clients sign in with Firebase and send the ID token as `Authorization: Bearer <token>`. The backend verifies it and stores no passwords.

## In place

Backend:

- `FirebaseGuard` protects every operation unless it is `@Public()`.
- `TokenVerifier` checks signature, project, issuer and expiry. If Google's keys cannot be loaded it answers 503, not 401, so clients do not sign people out during an outage.
- `me` returns the stored user. `syncCurrentUser` creates it, and refreshes its email address while the account has no role.
- `findAccount` (`src/shared/user`) reads the account of the signed-in person and refuses sessions that no longer count, see "Which sessions count". Always read the account through it.

Web:

- `/sign-in` signs in with email and password and sends password reset emails. It offers no account creation: tenants create theirs on `/invite`, from an invitation.
- `useSession` and `useSignOut` (`components/modules/auth/use-session.ts`) are how components reach the session. The TanStack Query cache is cleared whenever the account changes, also from another tab.
- `getToken()` returns the ID token, or `null` when signed out.
- `AccountGate` (`components/modules/account`) calls `syncCurrentUser` once per page load and account, and sends people to the area of their role, below a header with the sign-out button. It is for orientation only: the backend decides who may see which data.

Mobile has no sign-in: `getToken()` still returns `null`.

## Roles

An account has one role: `TENANT` or `PROPERTY_MANAGER`. `null` means it is not linked yet, and web shows an explanation instead of data. A manager who also rents a home needs a second account.

## Which sessions count

An account without a role gives access to nothing, so any valid token will do. Once an account has a role, the backend answers `UNAUTHORIZED` to every session that

- carries another email address than the stored one. The address is fixed from the moment the account gets its role, for managers as well. Capital letters do not matter. An account with a role and no stored address keeps the first one that arrives.
- began before `users.sessions_valid_from`. Whenever a tenant accepts a home, that becomes the sign-in time (`auth_time`) of the session that accepted. It never goes back. It is empty for managers, and for tenants from before this rule until they accept another home: their sessions have no such limit.

The reason: anybody can register any address in Firebase, also that of a future tenant. When the tenant resets the password and accepts, whoever was there before is out at once, although their token is still valid, and an email change that they started gives no access.

What people notice:

- After accepting an invitation, also one for a further home, a tenant has to sign in once more on every device where they signed in before they did on the one that accepted. Opening a used link again as the same account changes nothing.
- Nobody can change their email address in this app. If it is changed in Firebase, the account is refused. The next section says what to do.

### When the address of a tenant's account has changed

Never set the address back. Whoever changed it may have set a password through the new mailbox. With the old address back, they sign in with that password, and the backend cannot tell them from the tenant: it is the same account, the right address and a new sign-in.

A new invitation for the old account does not help either: the account stays refused. The only way is a new account:

1. The manager ends the tenancy under `/manage/properties`, for every home of the tenant. From then on the old account opens nothing, whatever its address is.
2. The operator disables the old account in the Firebase console, under Authentication, Users. Find it by its uid, because the address shown in Firebase may be the changed one. The uid is `firebase_uid` in the table `users`, in the row with the old address in `email`.
3. The manager adds the tenant again, with the address that the tenant wants to use, creates an invitation link and sends it.
4. The tenant opens the link and creates a new account with that address.

If the page in step 4 says that there already is an account, look the address up in the Firebase console. A disabled account keeps its address. If it is the old account that has it, delete that account there. Its row in our database stays and opens nothing. If it is another account, the tenant takes it over with "Forgot password", as with every invitation.

The new account sees the home, but not the requests that the old one sent. The manager still sees all requests of the unit, old and new, and can tell the tenant how the old ones stand.

Firebase also sends an email to the original address when the address of an account changes, with a link that revokes the change. That link sets the address back, so it carries the same danger. A tenant who gets such an email must not open the link and carry on, but tell the manager, who starts with step 1.

For managers there is no such way yet: properties belong to the account and cannot be moved to another one in the app. If the address of a manager's account has changed, do not set it back. Disable the account and find out who changed it.

## Invite a tenant

A manager adds the property, the unit and the tenant under `/manage/properties`, creates an invitation link and sends it to the tenant. The app sends no email itself. Managers see and change only their own properties.

The link is `<web address>/invite#<token>`. The tenant opens it, creates an account or signs in, confirms the email address with the link that Firebase sends, and accepts. Accepting links the tenant record to that account and gives it the role `TENANT`, if it had none. A tenant can accept invitations for several homes with one account. A manager account is refused.

What the link is worth:

- Only an account with a confirmed email address, and with the address of the tenant record, can accept. So the link alone is not enough. Send it to the tenant only all the same: a stranger who has the link and knows the address can create an account with it. Firebase then sends the confirmation email to the tenant, who expects an invitation and may click. That confirms the account of the stranger, who can now accept.
- So tell tenants: open a confirmation email only if you have just asked for it on the invitation page. If a stranger did get in, take the way described under "When the address of a tenant's account has changed".
- With another address the page says so, but not which one is right. If the manager mistyped it, they correct it in the tenant's details. The link stays valid.
- It works once and for 7 days. A new link makes the earlier ones invalid, and so does ending the tenancy. A used, expired or replaced link gives no access, and the page does not say which of these it is.
- The backend stores only a hash of the token, so the link is shown once and cannot be looked up. If it is lost, create a new one.
- The token stands after the `#`, so the browser does not send it with the page address. Keep it out of logs, caches and browser storage, also in new code: an error of the API client quotes the request, and with it the token.

The backend checks what does not depend on the link first: the session, the role, the confirmed address. So somebody who guesses links learns nothing from these answers. It compares the address only for a link that works.

If accepting fails half way, the tenant stays on the page and accepts again. The account exists by then, and a repeat by the same account is safe.

Made-up addresses cannot accept an invitation any more, because nobody can confirm them. To try things out, use one mailbox with additions, such as `name+tenant1@…`. `seed:demo` still works with made-up addresses: it accepts no invitation.

If the manager entered the address of the wrong person and that person accepted, end that tenancy, add the tenant again and send a new link. Ending a tenancy stops the access with the next request. The requests sent so far stay visible to the manager, also those of the wrong person.

## Set up Firebase

1. Create a Firebase project and register a web app in it.
2. Under Authentication, enable email/password sign-in. Keep self-registration and email enumeration protection switched on. A Firebase account alone gives no access.

   Leave every other sign-in method off: phone, email link, Google and the rest. The rules under "Which sessions count" were reviewed for email and password only, with email enumeration protection on: Firebase then changes an address only after somebody has opened the link sent to the new one. Another method, or switching that protection off, needs a new security review first.

3. Set `FIREBASE_PROJECT_ID` in `apps/backend/.env`. While it is empty, protected operations answer 503.
4. Set `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` and `NEXT_PUBLIC_FIREBASE_PROJECT_ID` in `apps/web/.env`: all three or none. Without them the app builds and `/sign-in` says that sign-in is not set up. They are public identifiers, inlined at build time.

`FIREBASE_PROJECT_ID` and `NEXT_PUBLIC_FIREBASE_PROJECT_ID` must name the same project, or the backend refuses every token.

## The first manager

There is no sign-up for managers: the operator creates the first one, and every other one, as described here.

Anybody can register any address, because self-registration is on and a new address is not confirmed. So never pick a uid by looking up an email address: it could belong to a stranger. Create the account yourself:

1. In the Firebase console, open Authentication, Users, Add user. Enter the person's email address and a long random password that you do not keep. Note the uid that is shown. If the address already exists, stop and find out who created it.
2. The person opens `/sign-in`, sets their own password with "Forgot password" and signs in once.
3. Run the script with the uid you noted. In a checkout: `yarn workspace backend manager:add --uid <uid>`. In the production container, which has no build step, from `apps/backend`: `node dist/scripts/manager-add --uid <uid>`.
4. The person reloads the page. From now on the email address of the account is fixed.

Demo accounts work the same way: add them in the console, note each uid, sign in once with each, then run `yarn workspace backend seed:demo --manager-uid <uid> --tenant-uid <uid>`. It is for local data only and refuses to run in production.

## Before production

- Verification does not detect a revoked or disabled account until its token expires, up to one hour. If that matters, add a revocation check.
- `email` is copied from the token and may be unconfirmed while an account has no role. Do not grant access based on it alone: check `emailVerified` too, as accepting an invitation does.
- Do the test below once with real Firebase, before the first real tenant. The automated tests use tokens of their own, so they show what the backend does, not what Firebase does.
- Invite no real tenant if step 7, 8, 9, 11 or 14 of the test fails, or if step 10 shows that an email change survives the password reset. Close that gap first. A step that was left out or stayed unclear counts as failed; only steps 11 and 12 may be left out, when the address in step 10 is still A.

### Test with real Firebase

Not done yet. The test plays an attack: a stranger registers the address of a tenant before the tenant does, and tries to stay in. What it says about Firebase is an expectation until somebody has done it. Afterwards, write the date and the results here.

What you need:

- The backend and the web app, connected to a Firebase project as described above, with made-up data only.
- A manager account, see "The first manager", with a property that has two units.
- Two mailboxes that you can read: A for the tenant and B for the stranger. A third address, C, may be an addition to B, such as `name+other@…`.
- Three browsers that share no sign-in: 1 for the stranger, 2 for the tenant, 3 for the manager. A private window counts as one more browser, but all private windows of one browser count as one.
- A terminal for the stranger's direct calls. Set these first and keep the terminal open. The web API key is `NEXT_PUBLIC_FIREBASE_API_KEY`.

  ```sh
  API="http://localhost:8080/graphql"
  KEY="<web API key>"
  ```

Read the whole test before you start. Steps 2 to 8 have to fit into one hour, because the token copied in step 2 is valid for one hour at most.

1. **The stranger registers address A.** In the Firebase console, open Authentication, Users, Add user. Enter address A and a password you know, and note the uid. In browser 1, sign in with them at `/sign-in`.
   - Expect: the page "Your account is not linked yet".
   - Otherwise: if the console says that the address exists, delete that test account and start again. If the page says that sign-in is not set up, see "Set up Firebase".

2. **Copy the stranger's token.** In browser 1, open the developer tools, Network, and reload the page. Choose the request to the backend and copy what follows `Bearer ` in its `Authorization` header. Then run:

   ```sh
   TOKEN="<token>"
   curl "$API" -H "Content-Type: application/json" -H "Authorization: Bearer $TOKEN" \
     -d '{"query":"{ me { id } }"}'
   ```

   - Expect: `data` with an `id`. The token works.
   - Otherwise: `Your session is invalid or expired.` means that the token was not copied completely, or that backend and web use different Firebase projects.

3. **The stranger starts an email change.** Run:

   ```sh
   curl "https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=$KEY" \
     -H "Content-Type: application/json" \
     -d '{"requestType":"VERIFY_AND_CHANGE_EMAIL","idToken":"'"$TOKEN"'","newEmail":"<address B>"}'
   ```

   - Expect: an answer without `error`, and an email in mailbox B. Do not open its link yet.
   - Otherwise: with an `error`, Firebase did not start the change. Compare the command and the token with the ones above. `CREDENTIAL_TOO_OLD_LOGIN_AGAIN` means that the sign-in is too long ago: sign out and in again in browser 1, repeat step 2 and then this step. If it still fails, note the message, continue, and leave out steps 10 to 12: that part is then not tested, and no real tenant may be invited yet.

4. **The manager invites the tenant.** In browser 3, open `/manage/properties`, add a tenant with address A to the first unit and create an invitation link.
   - Expect: the link is shown, once. Copy it.

5. **The tenant takes over the account.** In browser 2, open the link and create an account with address A and any password.
   - Expect: "There already is an account with this email address." Choose "Forgot password", send the link, open it in mailbox A and set a new password. Go back to the invitation and sign in with it.
   - Otherwise: if the page creates an account, step 1 used another address. Start again.

6. **The tenant accepts.** If the page asks to confirm the address, choose "Send the email", open the link in mailbox A and choose "I have confirmed it". It may not ask, because a password reset may already count as a confirmation. Then choose "Accept as" with address A.
   - Expect: the tenant area opens. Send a made-up request there. Step 13 needs it.
   - Otherwise: "This invitation was made for another email address" means that the address of the tenant record is not A. Correct it in browser 3 and accept again.

7. **The backend refuses the stranger's token.** Run the `curl "$API"` command of step 2 again, with the same token. Do not leave this out: in the browser, Firebase may sign the stranger out by itself, and that says nothing about the backend.
   - Expect: the code `UNAUTHORIZED` with the message `Your session is no longer valid. Sign in again.`
   - Otherwise: `Your session is invalid or expired.` means that the hour is over. That proves nothing: start again. An `id` means that the backend lets the stranger in: the protection does not work.

8. **Google refuses the stranger's token as well.** The stranger tries to set a password of their own:

   ```sh
   curl "https://identitytoolkit.googleapis.com/v1/accounts:update?key=$KEY" \
     -H "Content-Type: application/json" \
     -d '{"idToken":"'"$TOKEN"'","password":"<another password>"}'
   ```

   - Expect: an `error` with `TOKEN_EXPIRED` or `INVALID_ID_TOKEN`. The password reset ended the stranger's session.
   - Otherwise: `CREDENTIAL_TOO_OLD_LOGIN_AGAIN` only means that the stranger signed in too long ago to change a password, and says nothing about the reset. Try it with another test address: add the account in the console, sign in with it in browser 1 and copy the token, set a new password right away with "Forgot password" in browser 2, and run this command within two minutes. An `error` about the password or the key proves nothing: correct the command and repeat it. Without `error`, the stranger now has a password for the account with address A, and a new sign-in with it counts. That is a gap: stop here.

9. **The stranger's browser is out.** Reload browser 1. If it shows the sign-in page, try the password of step 1.
   - Expect: the sign-in page, which refuses the password, or "Please sign in again". No home.
   - Otherwise: if the home is shown, the protection does not work.

10. **The stranger completes the email change.** Open the link in mailbox B. Then look up the uid of step 1 in the Firebase console.
    - Expect, in the best case: the address is still A. The password reset ended the change. Leave out steps 11 and 12.
    - Otherwise: the address is B. The change survived the reset: the tenant is locked out, and no real tenant may be invited until this is closed. Do steps 11 and 12 to see how far the stranger gets.

11. **The stranger signs in with address B.** In browser 1, choose "Forgot password" at `/sign-in`, enter address B, set a password through mailbox B and sign in with it.
    - Expect: "Please sign in again", and no home.
    - Otherwise: if the home is shown, the protection does not work.

12. **The address is set back to A.** In mailbox A, open the link in the email from Firebase about the changed address. If it offers to set a new password, do not. In browser 1, sign out, then sign in with address A and the password of step 11.
    - Expect: the stranger sees the home. This is the known danger, and the reason never to set an address back.
    - Otherwise: if the stranger is refused, note at which point. The rule stays: one test does not show that it is safe every time. If there is no such email, note that too.

13. **The way out works.** Follow "When the address of a tenant's account has changed", with address A for the new account, browser 3 for the manager and browser 2 for the tenant. If the old account has address A at this point, it has to be deleted, not only disabled.
    - Expect: the new account sees the home, but not the request of step 6. The manager still sees that request. Browser 1 shows no home.
    - Otherwise: if the page says that there already is an account, the old one still has address A.

14. **An account with another address cannot accept.** In browser 3, add a tenant with address A to the second unit and create an invitation link. In browser 1, sign out and open that link. Create an account with address C, open the confirmation link that arrives in its mailbox, choose "I have confirmed it", then "Accept as" with address C.
    - Expect: "This invitation was made for another email address." Address A is not named.
    - Otherwise: if the page asks to confirm the address, that is not done yet. If it says that the link is no longer valid, the link was used or replaced, or it expired: create a new one. If it accepts, the check of the address does not work.

At the end, delete the test accounts in the Firebase console.
