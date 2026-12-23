import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@abriz/shared";

import { apiClient } from "~/libs/api/client";
import { HealthStatus } from "./HealthStatus";

const renderStatus = () =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <HealthStatus />
    </QueryClientProvider>,
  );

describe("HealthStatus", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("shows what the backend reports", async () => {
    vi.spyOn(apiClient, "request").mockResolvedValue({
      health: { status: "OK", database: "UP" },
    });
    renderStatus();

    expect(await screen.findByText("OK")).toBeTruthy();
    expect(screen.getByText("UP")).toBeTruthy();
  });

  it("shows the error when the backend cannot be reached", async () => {
    vi.spyOn(apiClient, "request").mockRejectedValue(
      new ApiError("network", "Could not reach the server."),
    );
    renderStatus();

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Could not reach the server.",
    );
  });
});
