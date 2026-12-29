import type { CreatePhotoUploadMutation } from "@abriz/types";

export type PhotoUpload = CreatePhotoUploadMutation["createPhotoUpload"];

export const UPLOAD_TIME_LIMIT = 60_000;

/**
 * Sends a photo to its signed link; false when it did not arrive. Never rejects
 * and never logs: an error could carry the link, which lets anyone upload.
 */
export async function uploadPhoto(
  { url, headers }: PhotoUpload,
  photo: Blob,
  signal: AbortSignal,
): Promise<boolean> {
  if (signal.aborted) return false;
  const attempt = new AbortController();
  const stop = () => attempt.abort();
  const timer = setTimeout(stop, UPLOAD_TIME_LIMIT);
  signal.addEventListener("abort", stop);

  try {
    const response = await fetch(url, {
      method: "PUT",
      // Exactly what the link was signed for.
      headers: headers.map(({ name, value }): [string, string] => [
        name,
        value,
      ]),
      body: photo,
      credentials: "omit",
      signal: attempt.signal,
    });

    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);
  }
}
