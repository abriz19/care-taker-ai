import { Button } from "~/components/ui/Button";

/** Without a message nothing shows, but the alert stays for screen readers. */
export function LoadFailed({
  message,
  onRetry,
}: {
  message: string | undefined;
  onRetry: () => void;
}) {
  return (
    <div className="space-y-2">
      <p role="alert" className="text-red-700">
        {message}
      </p>
      {message && <Button onClick={onRetry}>Try again</Button>}
    </div>
  );
}
