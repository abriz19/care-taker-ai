import { useQuery } from "@tanstack/react-query";

import { HealthDocument } from "@abriz/types";

import { apiClient } from "~/libs/api/client";

export const useHealth = () =>
  useQuery({
    queryKey: ["health"],
    queryFn: () => apiClient.request(HealthDocument, {}),
  });
