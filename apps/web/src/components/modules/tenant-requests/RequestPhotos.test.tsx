import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  MyMaintenanceRequestDocument,
  MyMaintenanceRequestStatusDocument,
  type TenantRequestFieldsFragment,
} from "@abriz/types";

import { RequestDetail } from "./RequestDetail";
import { RequestPhotos } from "./RequestPhotos";

const fake = vi.hoisted(() => ({ request: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("~/libs/firebase", () => ({
  getFirebaseAuth: () => ({ currentUser: { uid: "uid-tenant" } }),
}));
vi.mock("~/libs/api/client", () => ({ apiClient: { request: fake.request } }));

const link = (name: string) => `https://storage.test/${name}?signature=${name}`;
const photo = () => screen.getByRole<HTMLImageElement>("img");
const opener = () => photo().closest("a");

describe("the photos of a request", () => {
  afterEach(cleanup);

  it("names each photo by its place", () => {
    render(
      <RequestPhotos
        photos={[
          { id: "p-1", url: link("a") },
          { id: "p-2", url: link("b") },
        ]}
      />,
    );

    expect(screen.getByRole("img", { name: "Photo 1 of 2" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "Photo 2 of 2" })).toBeTruthy();
  });

  it("opens a photo in a new tab that is not told where it came from", () => {
    render(<RequestPhotos photos={[{ id: "p-1", url: link("a") }]} />);

    expect(opener()?.getAttribute("href")).toBe(link("a"));
    expect(opener()?.target).toBe("_blank");
    expect(opener()?.rel).toBe("noreferrer");
    expect(photo().getAttribute("referrerpolicy")).toBe("no-referrer");
  });

  it("opens the newest link without loading the picture again", () => {
    const view = render(
      <RequestPhotos photos={[{ id: "p-1", url: link("a") }]} />,
    );
    view.rerender(<RequestPhotos photos={[{ id: "p-1", url: link("b") }]} />);

    expect(photo().getAttribute("src")).toBe(link("a"));
    expect(opener()?.getAttribute("href")).toBe(link("b"));
  });

  it.each(["before", "after"])(
    "takes a newer link that came %s the picture failed to load",
    (when) => {
      const view = render(
        <RequestPhotos photos={[{ id: "p-1", url: link("a") }]} />,
      );
      const next = () =>
        view.rerender(
          <RequestPhotos photos={[{ id: "p-1", url: link("b") }]} />,
        );
      if (when === "before") next();
      fireEvent.error(photo());
      if (when === "after") next();

      expect(photo().getAttribute("src")).toBe(link("b"));
    },
  );

  it("says that a photo cannot be shown when there is no link", () => {
    render(<RequestPhotos photos={[{ id: "p-1", url: null }]} />);

    expect(screen.queryByRole("img")).toBeNull();
    expect(
      screen.getByText("Photo 1 of 1 cannot be shown at the moment."),
    ).toBeTruthy();
  });

  it("keeps a picture that it shows when a later read has no link", () => {
    const view = render(
      <RequestPhotos photos={[{ id: "p-1", url: link("a") }]} />,
    );
    view.rerender(<RequestPhotos photos={[{ id: "p-1", url: null }]} />);

    expect(photo().getAttribute("src")).toBe(link("a"));
    expect(opener()?.getAttribute("href")).toBe(link("a"));
    expect(screen.queryByText(/cannot be shown/)).toBeNull();
  });

  it("shows the photo once a later read brings a link", () => {
    const view = render(<RequestPhotos photos={[{ id: "p-1", url: null }]} />);
    view.rerender(<RequestPhotos photos={[{ id: "p-1", url: link("a") }]} />);

    expect(photo().getAttribute("src")).toBe(link("a"));
  });
});

const stored: TenantRequestFieldsFragment = {
  id: "request-1",
  status: "SUBMITTED",
  unit: {
    id: "unit-1",
    label: "Flat 1",
    propertyName: "Test House",
    propertyAddress: "1 Test Street",
  },
  description: "The tap drips.",
  photos: [{ id: "p-1", url: link("a") }],
  visitWindows: [],
  permissionToEnter: false,
  contactName: "Test Tenant",
  contactPhone: "555 0100",
  safetyGuidance: [],
  openQuestions: [],
  createdAt: "2030-01-01T09:00:00.000Z",
  updatedAt: "2030-01-01T09:00:00.000Z",
};

describe("the tenant's request page", () => {
  let reads = 0;

  beforeEach(() => {
    reads = 0;
    vi.resetAllMocks();
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  const open = async (change: Partial<TenantRequestFieldsFragment> = {}) => {
    fake.request.mockImplementation((document: unknown) => {
      if (document === MyMaintenanceRequestDocument) reads += 1;
      const request = { ...stored, ...change };

      return Promise.resolve({
        myMaintenanceRequest:
          document === MyMaintenanceRequestStatusDocument
            ? {
                id: request.id,
                status: request.status,
                updatedAt: request.updatedAt,
              }
            : request,
      });
    });
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <RequestDetail id="request-1" />
      </QueryClientProvider>,
    );
    await screen.findByText("The tap drips.");
  };
  const wait = (minutes: number) =>
    act(() => vi.advanceTimersByTimeAsync(minutes * 60_000));

  it("shows the photos", async () => {
    await open();

    expect(screen.getByRole("img", { name: "Photo 1 of 1" })).toBeTruthy();
  });

  it("asks for new links before the ones it has run out", async () => {
    await open();
    const before = reads;
    await wait(5);

    expect(reads).toBeGreaterThan(before);
  });

  it("does not read a request without photos again and again", async () => {
    await open({ photos: [] });
    await wait(11);

    expect(reads).toBe(1);
  });
});
