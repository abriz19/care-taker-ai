import { createApiClient } from "@abriz/shared";

import { env } from "@/config/env";
import { getToken } from "@/config/get-token";

export const apiClient = createApiClient({
  url: env.EXPO_PUBLIC_API_URL,
  getToken,
});
