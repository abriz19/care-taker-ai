import { SignOutButton } from "~/components/modules/auth/SignOutButton";

export function NotLinked({ email }: { email: string | null }) {
  return (
    <main className="mx-auto max-w-md space-y-4 px-4 py-16">
      <h1 className="text-2xl font-semibold">Your account is not linked yet</h1>
      <p>
        You are signed in, but your account is not connected to a home or a
        property yet. That is why there is nothing to see here.
      </p>
      <p>
        Do you have an invitation link? Open it again and accept the invitation
        there.
      </p>
      <p>
        Otherwise, please contact your property manager. Once your account is
        linked, reload this page.
      </p>
      {email && (
        <p>
          You are signed in as <strong className="break-all">{email}</strong>.
        </p>
      )}
      <SignOutButton />
    </main>
  );
}
