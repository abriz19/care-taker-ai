"use client";

import { useState, type ReactNode } from "react";

import { Button } from "~/components/ui/Button";
import { useSignOut } from "./use-session";

export function SignOutButton({
  disabled = false,
  children = "Sign out",
}: {
  disabled?: boolean;
  children?: ReactNode;
}) {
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
        disabled={disabled || status === "pending"}
        onClick={() => void handleClick()}
      >
        {children}
      </Button>
      {status === "failed" && (
        <p role="alert" className="text-sm text-red-700">
          Signing out did not work. Please try again.
        </p>
      )}
    </>
  );
}
