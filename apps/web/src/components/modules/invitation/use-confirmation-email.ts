import { useCallback, useEffect, useRef, useState } from "react";

import { sendConfirmationEmail } from "~/components/modules/auth/credentials";

const PAUSE = 60_000;

type Delivery =
  | { status: "none" | "sending" | "sent" }
  | { status: "failed"; message: string };

/** The email that confirms the address: at most one a minute. */
export function useConfirmationEmail(uid: string, sendsByItself: boolean) {
  const [delivery, setDelivery] = useState<Delivery>({ status: "none" });
  const [isPausing, setIsPausing] = useState(false);
  // State comes with the next render, too late for a second click.
  const isBlocked = useRef(false);

  const send = useCallback(async () => {
    if (isBlocked.current) return;
    isBlocked.current = true;
    setDelivery({ status: "sending" });
    const message = await sendConfirmationEmail(uid);

    if (message) {
      isBlocked.current = false;
      setDelivery({ status: "failed", message });

      return;
    }
    setDelivery({ status: "sent" });
    setIsPausing(true);
    setTimeout(() => {
      isBlocked.current = false;
      setIsPausing(false);
    }, PAUSE);
  }, [uid]);

  const hasSentByItself = useRef(false);
  useEffect(() => {
    if (!sendsByItself || hasSentByItself.current) return;
    hasSentByItself.current = true;
    void send();
  }, [sendsByItself, send]);

  return { delivery, isPausing, send };
}
