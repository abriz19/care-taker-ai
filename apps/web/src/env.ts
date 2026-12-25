import { z } from "zod";

const FIREBASE_SETTINGS = [
  "NEXT_PUBLIC_FIREBASE_API_KEY",
  "NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN",
  "NEXT_PUBLIC_FIREBASE_PROJECT_ID",
] as const;

const optionalSetting = z.string().trim().default("");

/** Read `env`, not process.env: a missing value fails here, by name. */
export const env = z
  .object({
    NEXT_PUBLIC_API_URL: z.url(),
    NEXT_PUBLIC_FIREBASE_API_KEY: optionalSetting,
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: optionalSetting,
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: optionalSetting,
  })
  .transform((values, context) => {
    const missing = FIREBASE_SETTINGS.filter((name) => !values[name]);
    const isPartlySet =
      missing.length > 0 && missing.length < FIREBASE_SETTINGS.length;

    if (isPartlySet) {
      for (const name of missing) {
        context.addIssue({
          code: "custom",
          path: [name],
          message: "Set all three Firebase settings, or none of them.",
        });
      }
    }

    return {
      NEXT_PUBLIC_API_URL: values.NEXT_PUBLIC_API_URL,
      /** Null when sign-in is not set up. */
      firebase:
        missing.length === 0
          ? {
              apiKey: values.NEXT_PUBLIC_FIREBASE_API_KEY,
              authDomain: values.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
              projectId: values.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
            }
          : null,
    };
  })
  // Each name is written out, because Next.js only inlines literal references.
  .parse({
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
    NEXT_PUBLIC_FIREBASE_API_KEY: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN:
      process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    NEXT_PUBLIC_FIREBASE_PROJECT_ID:
      process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  });
