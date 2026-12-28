import type { Metadata } from "next";

import { Invitation } from "~/components/modules/invitation/Invitation";

export const metadata: Metadata = {
  title: "Your invitation",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function InvitePage() {
  return <Invitation />;
}
