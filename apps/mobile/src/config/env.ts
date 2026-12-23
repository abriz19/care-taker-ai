import { z } from "zod";

const envSchema = z.object({ EXPO_PUBLIC_API_URL: z.url() });

export const parseEnv = (values: Record<string, string | undefined>) =>
  envSchema.parse(values);

/** Metro inlines the variable only when it is written out in full like this. */
export const env = parseEnv({
  EXPO_PUBLIC_API_URL: process.env.EXPO_PUBLIC_API_URL,
});
