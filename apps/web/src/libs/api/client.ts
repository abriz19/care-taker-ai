import { createApiClient } from "@abriz/shared";

import { env } from "~/env";
import { getToken } from "./get-token";

export const apiClient = createApiClient({
  url: env.NEXT_PUBLIC_API_URL,
  getToken,
});
