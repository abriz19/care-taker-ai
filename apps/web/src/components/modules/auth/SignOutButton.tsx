"use client";

import { useState } from "react";

import { Button } from "~/components/ui/Button";
import { useSignOut } from "./use-session";

export function SignOutButton() {
  const signOut = useSignOut();
  const [status, setStatus] = useState<"idle" | "pending" | "failed">("idle");

  const handleClick = async () => {
    setStatus("pending");
    try {
      await signOut();
      setStatus("idle");
    } catch {
      setStatus("failed");
    }
  };

  return (
    <>
      <Button
        disabled={status === "pending"}
        onClick={() => void handleClick()}
      >
        Sign out
      </Button>
      {status === "failed" && (
        <p role="alert" className="text-sm text-red-700">
          Signing out did not work. Please try again.
        </p>
      )}
    </>
  );
}
