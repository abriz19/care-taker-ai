import { z } from "zod";

/** Read `env`, not process.env: a missing value fails here, by name. */
export const env = z
  .object({ NEXT_PUBLIC_API_URL: z.url() })
  .parse({ NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL });
