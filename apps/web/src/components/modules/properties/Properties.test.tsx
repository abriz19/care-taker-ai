import { inspect } from "node:util";
import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@abriz/shared";
import {
  AddTenantDocument,
  CreateInvitationDocument,
  CreatePropertyDocument,
  CreateUnitDocument,
  EndTenancyDocument,
  ManagedPropertiesDocument,
  UpdatePropertyDocument,
  UpdateTenantDocument,
  UpdateUnitDocument,
  type ManagedPropertyFieldsFragment,
  type ManagedTenantFieldsFragment,
} from "@abriz/types";

import { PropertyList } from "./PropertyList";

const fake = vi.hoisted(() => ({
  request: vi.fn(),
  writeText: vi.fn<(text: string) => Promise<void>>(),
}));

vi.mock("~/libs/api/client", () => ({ apiClient: { request: fake.request } }));

const TOKEN = "aB3_".repeat(10) + "x-9";
const LINK = `${window.location.origin}/invite#${TOKEN}`;
const EXPIRES = "2030-01-08T09:00:00.000Z";

const tenant = (
  name: string,
  change: Partial<ManagedTenantFieldsFragment> = {},
): ManagedTenantFieldsFragment => ({
  id: `tenant-${name}`,
  name,
  email: `${name.toLowerCase()}@example.test`,
  phone: null,
  access: "NOT_INVITED",
  invitationExpiresAt: null,
  ...change,
});

const house = (
  tenants: ManagedTenantFieldsFragment[] = [],
): ManagedPropertyFieldsFragment => ({
  id: "property-1",
  name: "Test House",
  address: "1 Test Street",
  units: [{ id: "unit-1", label: "Flat 1", tenants }],
});

/** What the list answers. A test changes it as the backend would. */
let properties: ManagedPropertyFieldsFragment[];
let changes: { document: unknown; variables: unknown }[];
/** Answers of changes, used in order. Without one a change succeeds. */
let answers: (() => Promise<unknown>)[];

const renderList = async () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <PropertyList />
    </QueryClientProvider>,
  );
  await screen.findByRole("button", { name: "Add a property" });

  return queryClient;
};

const open = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => open("Save");
const expectFocus = (element: () => Element | null) =>
  vi.waitFor(() => expect(document.activeElement).toBe(element()));
const refuse = (error: ApiError) => () => Promise.reject(error);
const offline = refuse(new ApiError("network", "Could not reach the server."));

describe("the manager's properties", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    properties = [house()];
    changes = [];
    answers = [];
    fake.request.mockImplementation((document: unknown, variables: unknown) => {
      if (document === ManagedPropertiesDocument) {
        return Promise.resolve({ managedProperties: properties });
      }
      changes.push({ document, variables });
      const answer = answers.shift();
      if (answer) return answer();

      return Promise.resolve(
        document === CreateInvitationDocument
          ? { createInvitation: { token: TOKEN, expiresAt: EXPIRES } }
          : {},
      );
    });
    vi.stubGlobal("navigator", {
      ...window.navigator,
      clipboard: { writeText: fake.writeText },
    });
  });
  afterEach(() => {
    cleanup();
    onlineManager.setOnline(true);
    vi.unstubAllGlobals();
  });

  describe("list", () => {
    it("shows every kind of access in plain words", async () => {
      properties = [
        house([
          tenant("Anna"),
          tenant("Ben", { access: "INVITED", invitationExpiresAt: EXPIRES }),
          tenant("Cleo", {
            access: "INVITATION_EXPIRED",
            invitationExpiresAt: "2020-01-08T09:00:00.000Z",
          }),
          tenant("Dana", { access: "ACTIVE", phone: "555 0100" }),
          tenant("Emil", { access: "ENDED" }),
        ]),
      ];
      await renderList();

      const lines = (list: string) =>
        within(screen.getByRole("list", { name: list }))
          .getAllByRole("listitem")
          .map((item) => item.textContent);
      const current = lines("Tenants of Flat 1");
      expect(current).toHaveLength(4);
      expect(current[0]).toContain("Not invited yet");
      expect(current[1]).toMatch(/Invited, the link works until .*2030/);
      expect(current[2]).toMatch(/Invitation expired on .*2020/);
      expect(current[3]).toContain("Active");
      expect(current[3]).toContain("555 0100");
      expect(lines("Moved out of Flat 1")).toEqual([
        "Emilemil@example.testMoved out, no access",
      ]);
      expect(
        screen.queryByRole("button", { name: /invitation link for Dana/ }),
      ).toBeNull();
      expect(screen.queryByRole("button", { name: /Emil/ })).toBeNull();
    });

    it.each([
      ["properties", [], /You have no properties yet\. Add the first one/],
      ["units", [{ ...house(), units: [] }], /No units yet\. Add each home/],
      ["tenants", [house()], /Add the tenant first, then create an invitation/],
    ])("says what to do without %s", async (_case, list, text) => {
      properties = list;
      await renderList();

      expect(screen.getByText(text)).toBeTruthy();
    });

    it("shows why it could not be loaded, and tries again", async () => {
      fake.request.mockImplementationOnce(offline);
      render(
        <QueryClientProvider
          client={
            new QueryClient({ defaultOptions: { queries: { retry: false } } })
          }
        >
          <PropertyList />
        </QueryClientProvider>,
      );
      expect(await screen.findByText("Could not reach the server.")).toBe(
        screen.getByRole("alert"),
      );
      expect(screen.queryByRole("button", { name: "Add a property" })).toBe(
        null,
      );
      open("Try again");

      expect(await screen.findByText("Test House")).toBeTruthy();
    });
  });

  describe("forms", () => {
    const ANNA = tenant("Anna", { phone: "555 0100" });

    it.each([
      [
        "Add a property",
        { "Name of the property": "New House", Address: "2 Test Street" },
        CreatePropertyDocument,
        { input: { name: "New House", address: "2 Test Street" } },
      ],
      [
        "Edit Test House",
        { Address: "3 Test Street" },
        UpdatePropertyDocument,
        {
          id: "property-1",
          input: { name: "Test House", address: "3 Test Street" },
        },
      ],
      [
        "Add a unit to Test House",
        { "Name of the unit": "Flat 2" },
        CreateUnitDocument,
        { propertyId: "property-1", label: "Flat 2" },
      ],
      [
        "Edit Flat 1",
        { "Name of the unit": "Flat 1a" },
        UpdateUnitDocument,
        { id: "unit-1", label: "Flat 1a" },
      ],
      [
        "Add a tenant to Flat 1",
        {
          "Name of the tenant": "Ben",
          "Email address": "\u200Bben@example.test",
        },
        AddTenantDocument,
        {
          unitId: "unit-1",
          input: { name: "Ben", email: "ben@example.test", phone: null },
        },
      ],
      [
        "Edit Anna",
        { "Phone number (optional)": " " },
        UpdateTenantDocument,
        {
          id: "tenant-Anna",
          input: { name: "Anna", email: "anna@example.test", phone: null },
        },
      ],
    ])(
      "“%s” sends what was typed, closes and gives the focus back",
      async (title, typed, document_, variables) => {
        properties = [house([ANNA])];
        await renderList();
        open(title);
        expect(document.activeElement).toBe(
          within(screen.getByRole("form", { name: title })).getAllByRole(
            "textbox",
          )[0],
        );
        for (const [label, value] of Object.entries(typed)) type(label, value);
        save();

        await expectFocus(() => screen.queryByRole("button", { name: title }));
        expect(changes).toEqual([{ document: document_, variables }]);
        expect(screen.queryByRole("form")).toBeNull();
      },
    );

    it("shows the new entry by the time the form is closed", async () => {
      await renderList();
      open("Add a unit to Test House");
      type("Name of the unit", "Flat 2");
      answers = [
        () => {
          const [property] = properties;
          if (property) {
            properties = [
              {
                ...property,
                units: [
                  ...property.units,
                  { id: "unit-2", label: "Flat 2", tenants: [] },
                ],
              },
            ];
          }

          return Promise.resolve({});
        },
      ];
      save();
      await vi.waitFor(() => expect(screen.queryByRole("form")).toBeNull());

      expect(screen.getByRole("region", { name: "Flat 2" })).toBeTruthy();
    });

    it("creates one entry on a double click", async () => {
      let answer: (value: unknown) => void = () => undefined;
      answers = [() => new Promise((resolve) => (answer = resolve))];
      await renderList();
      open("Add a property");
      const button = screen.getByRole("button", { name: "Save" });
      const form = button.closest("form");
      if (!form) throw new Error("No form");
      // In one go, before React shows the button as disabled.
      form.requestSubmit();
      form.requestSubmit();
      await screen.findByRole("button", { name: "Saving…" });
      fireEvent.submit(form);
      answer({});

      await vi.waitFor(() => expect(screen.queryByRole("form")).toBeNull());
      expect(changes).toHaveLength(1);
    });

    it("explains refused fields in plain words and focuses the first", async () => {
      await renderList();
      answers = [
        refuse(
          new ApiError("request", "email must be an email", {
            fieldErrors: {
              email: ["email must be an email"],
              phone: ["phone must be a phone number"],
            },
          }),
        ),
      ];
      open("Add a tenant to Flat 1");
      type("Name of the tenant", "Ben");
      save();

      expect(
        await screen.findByText(
          "Enter an email address like name@example.com.",
        ),
      ).toBeTruthy();
      expect(screen.getByText(/^Enter a phone number of 5 to 30/)).toBeTruthy();
      expect(screen.queryByText("email must be an email")).toBeNull();
      const email = screen.getByLabelText("Email address");
      expect(email.getAttribute("aria-invalid")).toBe("true");
      await expectFocus(() => email);
      expect(
        screen.getByLabelText<HTMLInputElement>("Name of the tenant").value,
      ).toBe("Ben");

      save();
      await vi.waitFor(() => expect(screen.queryByRole("form")).toBeNull());
    });

    it("shows a name that is taken at the field", async () => {
      const taken = "This property already has a unit with this name.";
      await renderList();
      answers = [refuse(new ApiError("request", taken))];
      open("Add a unit to Test House");
      type("Name of the unit", "Flat 1");
      save();

      await screen.findByText(taken);
      const field = screen.getByLabelText("Name of the unit");
      expect(field.getAttribute("aria-invalid")).toBe("true");
      await expectFocus(() => field);
    });

    it("says that a change without an answer may have been stored", async () => {
      await renderList();
      answers = [offline];
      onlineManager.setOnline(false);
      open("Add a property");
      save();

      const alert = await screen.findByText(/Could not reach the server/);
      expect(alert.textContent).toContain(
        "Check the list before you try again.",
      );
      await expectFocus(() => alert);
      // And the list is loaded again, to be checked.
      await vi.waitFor(() =>
        expect(
          fake.request.mock.calls.filter(
            ([document_]) => document_ === ManagedPropertiesDocument,
          ),
        ).toHaveLength(2),
      );
    });

    it("says that the list is old when it cannot be loaded after a change", async () => {
      await renderList();
      open("Add a property");
      answers = [
        () => {
          fake.request.mockImplementationOnce(offline);

          return Promise.resolve({});
        },
      ];
      save();

      expect(
        await screen.findByText(
          "Could not reach the server. This list may be out of date.",
        ),
      ).toBeTruthy();
      expect(screen.getByText("Test House")).toBeTruthy();
    });

    it("sends nothing when it is cancelled", async () => {
      await renderList();
      open("Add a property");
      open("Cancel");

      await expectFocus(() =>
        screen.queryByRole("button", { name: "Add a property" }),
      );
      expect(changes).toEqual([]);
    });
  });

  describe("invitation link", () => {
    const CREATE = "Create invitation link for Anna";
    const panel = () =>
      screen.findByRole("region", { name: "Invitation link for Anna" });

    beforeEach(() => {
      properties = [house([tenant("Anna")])];
    });

    it("shows the link with what it is worth, and copies it", async () => {
      fake.writeText.mockResolvedValue();
      await renderList();
      open(CREATE);

      const shown = await panel();
      expect(changes).toEqual([
        {
          document: CreateInvitationDocument,
          variables: { tenantId: "tenant-Anna" },
        },
      ]);
      expect(
        screen.getByLabelText<HTMLInputElement>("Invitation link").value,
      ).toBe(LINK);
      expect(shown.textContent).toContain(
        "Send this link to Anna and to nobody else",
      );
      expect(shown.textContent).toMatch(/It works once, until .*2030/);
      expect(shown.textContent).toContain(
        "An earlier link for this tenant no longer works.",
      );
      await vi.waitFor(() =>
        expect(shown.contains(document.activeElement)).toBe(true),
      );

      open("Copy link");
      expect(await screen.findByText("The link is copied.")).toBeTruthy();
      expect(fake.writeText).toHaveBeenCalledExactlyOnceWith(LINK);
    });

    it("selects the link when the browser does not copy", async () => {
      vi.stubGlobal("navigator", { ...window.navigator, clipboard: undefined });
      await renderList();
      open(CREATE);
      await panel();
      open("Copy link");

      await screen.findByText(/copy it yourself/);
      const input = screen.getByLabelText<HTMLInputElement>("Invitation link");
      expect(document.activeElement).toBe(input);
      expect([input.selectionStart, input.selectionEnd]).toEqual([
        0,
        LINK.length,
      ]);
    });

    it("keeps the token out of cache, storage, address and log", async () => {
      const logged: unknown[] = [];
      for (const method of ["log", "info", "warn", "error"] as const) {
        vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
          logged.push(...args);
        });
      }
      const queryClient = await renderList();
      open(CREATE);
      await panel();

      const kept = JSON.stringify([
        queryClient
          .getQueryCache()
          .getAll()
          .map(({ state }) => state),
        queryClient
          .getMutationCache()
          .getAll()
          .map(({ state }) => state),
        { ...localStorage },
        { ...sessionStorage },
        window.location.href,
        logged.map((value) => inspect(value, { depth: 8 })),
      ]);
      expect(kept).toContain("Test House");
      expect(kept).not.toContain(TOKEN);
      vi.restoreAllMocks();
    });

    it("shows it once: afterwards it is gone", async () => {
      await renderList();
      open(CREATE);
      await panel();
      open("Done");

      await expectFocus(() => screen.queryByRole("button", { name: CREATE }));
      expect(document.body.innerHTML).not.toContain(TOKEN);
    });

    it("creates one link on a double click", async () => {
      await renderList();
      const button = screen.getByRole("button", { name: CREATE });
      button.click();
      button.click();
      await panel();

      expect(changes).toHaveLength(1);
      expect(screen.queryByRole("button", { name: /^Create/ })).toBeNull();
    });

    it("warns that a new link replaces the one that was sent", async () => {
      properties = [
        house([
          tenant("Anna", { access: "INVITED", invitationExpiresAt: EXPIRES }),
        ]),
      ];
      await renderList();

      expect(
        screen.getByText("A new link makes the one you sent before invalid."),
      ).toBeTruthy();
      expect(
        screen.getByRole("button", {
          name: "Create a new invitation link for Anna",
        }),
      ).toBeTruthy();
    });

    it("warns that a sent link may be invalid when the answer got lost", async () => {
      await renderList();
      answers = [offline];
      open(CREATE);

      expect(
        await screen.findByText(
          "Could not reach the server. A link you sent before may no longer work. Please create a new one.",
        ),
      ).toBeTruthy();
    });

    it("shows why no link was created, and tries again", async () => {
      await renderList();
      answers = [
        refuse(new ApiError("request", "This tenant already has access.")),
      ];
      open(CREATE);

      const alert = await screen.findByText("This tenant already has access.");
      await expectFocus(() => alert);
      open(CREATE);
      await panel();
      expect(screen.queryByText("This tenant already has access.")).toBeNull();
    });
  });

  describe("end of a tenancy", () => {
    const END = "End tenancy of Anna";
    const group = () =>
      screen.getByRole("group", { name: "End the tenancy of Anna" });

    beforeEach(() => {
      properties = [house([tenant("Anna", { access: "ACTIVE" })])];
    });

    it("asks first and says what happens", async () => {
      await renderList();
      open(END);

      expect(group().textContent).toContain("stops at once");
      expect(group().textContent).toContain(
        "The requests sent so far stay in your list.",
      );
      expect(group().contains(document.activeElement)).toBe(true);
      expect(changes).toEqual([]);
      open("Cancel");
      await expectFocus(() => screen.queryByRole("button", { name: END }));
      expect(changes).toEqual([]);
    });

    it("moves the tenant to those who moved out", async () => {
      await renderList();
      open(END);
      answers = [
        () => {
          properties = [house([tenant("Anna", { access: "ENDED" })])];

          return Promise.resolve({});
        },
      ];
      open("End tenancy now");

      const list = await screen.findByRole("list", {
        name: "Moved out of Flat 1",
      });
      expect(list.textContent).toContain("Anna");
      expect(changes).toEqual([
        {
          document: EndTenancyDocument,
          variables: { tenantId: "tenant-Anna" },
        },
      ]);
      await expectFocus(() => screen.getByRole("heading", { name: "Flat 1" }));
      expect(screen.getByText("The tenancy of Anna has ended.")).toBeTruthy();
    });

    it("no longer says that it ended when the next action starts", async () => {
      await renderList();
      open(END);
      open("End tenancy now");
      await screen.findByText("The tenancy of Anna has ended.");
      open("Add a tenant to Flat 1");

      expect(screen.queryByText("The tenancy of Anna has ended.")).toBeNull();
    });

    it("says that it ended also when the list does not load again", async () => {
      await renderList();
      open(END);
      answers = [
        () => {
          fake.request.mockImplementationOnce(offline);

          return Promise.resolve({});
        },
      ];
      open("End tenancy now");

      expect(
        await screen.findByText("The tenancy of Anna has ended."),
      ).toBeTruthy();
      expect(screen.getByText("Moved out, no access")).toBeTruthy();
      expect(screen.queryByRole("group")).toBeNull();
      expect(screen.queryByRole("button", { name: /Anna/ })).toBeNull();
      expect(screen.getByText(/This list may be out of date\./)).toBeTruthy();
    });

    it("says when it did not work", async () => {
      await renderList();
      open(END);
      answers = [offline];
      open("End tenancy now");

      const alert = await screen.findByText("Could not reach the server.");
      expect(group().contains(alert)).toBe(true);
      open("End tenancy now");
      await vi.waitFor(() => expect(changes).toHaveLength(2));
    });
  });
});
