/**
 * Sign-in from the browser to the wire: the installed Firebase SDK, the real
 * API client, providers, pages and gate. Only HTTP (fetch) is faked, plus the
 * Next.js router. All accounts and settings are invented.
 *
 * jsdom has no IndexedDB, so the SDK stores the session in localStorage.
 */
import {
  Profiler,
  useSyncExternalStore,
  type ComponentType,
  type ReactNode,
} from "react";
import {
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { UserRole } from "@abriz/types";

// Tests run in Node, where "firebase/auth" resolves to the build without
// browser storage. This is the build the web app ships.
vi.mock(
  "firebase/auth",
  () =>
    import("../../../../../../node_modules/@firebase/auth/dist/esm/index.js"),
);

const router = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const state = { path: "/", visited: [] as string[] };

  return {
    state,
    replace: (path: string) => {
      state.path = path;
      state.visited.push(path);
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  };
});

vi.mock("next/navigation", () => {
  const value = { replace: router.replace };

  return {
    useRouter: () => value,
    useSearchParams: () => new URLSearchParams(),
  };
});

interface Person {
  uid: string;
  userId: string;
  email: string;
  password: string;
  role: UserRole | null;
}

const person = (name: string, role: UserRole | null): Person => ({
  uid: `uid-${name}`,
  userId: `user-${name}`,
  email: `${name}@example.com`,
  password: `${name}-password`,
  role,
});

const TENANT = person("tenant", "TENANT");
const MANAGER = person("manager", "PROPERTY_MANAGER");
const UNLINKED = person("unlinked", null);
const PEOPLE = [TENANT, MANAGER, UNLINKED];

const API_URL = "http://api.test/graphql";
const IDENTITY = "https://identitytoolkit.googleapis.com/v1/accounts:";
const TOKEN_URL = "https://securetoken.googleapis.com/v1/token";

const WRONG = "The email address or password is not correct.";
const NO_CONNECTION =
  "No connection. Check your internet connection and try again.";
const GENERIC = "Signing in did not work. Please try again.";
const SENT = /If there is an account for this email address/;
const NOT_LINKED = "Your account is not linked yet";
const NOT_LOADED = "Your account could not be loaded";
const TENANT_AREA = "Your requests";
const MANAGER_AREA = "Maintenance requests";
const TECHNICAL =
  /firebase|auth\/|googleapis|INVALID_|EMAIL_|_NOT_|TOO_MANY|USER_|API key|referer|TypeError|fetch/i;

interface Call {
  url: string;
  body: string;
  authorization: string | null;
}

interface Backend {
  calls: Call[];
  /** Requests to anywhere the fake does not know. Must stay empty. */
  unexpected: string[];
  /** Data asked for by a role that may not see it. Must stay empty. */
  forbidden: string[];
  enumerationProtection: boolean;
  /** Replaces the answer of every call to Firebase. */
  firebase: (() => Promise<Response>) | null;
  /** Replaces the answer of the API. Null falls through to the normal one. */
  api: ((who: Person, body: string) => Promise<Response> | null) | null;
  tokens: Map<string, Person>;
}

let backend: Backend;
let commits: string[];
let queryClient: QueryClient;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

const firebaseError =
  (message: string, status = 400) =>
  () =>
    Promise.resolve(
      json(
        {
          error: {
            code: status,
            message,
            errors: [{ message, domain: "global", reason: "invalid" }],
          },
        },
        status,
      ),
    );

const offline = () => Promise.reject(new TypeError("Failed to fetch"));

const base64Url = (value: object) =>
  btoa(JSON.stringify(value))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");

/** Unsigned but well formed: the SDK reads the times out of the token. */
function issueToken(who: Person): string {
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    sub: who.uid,
    user_id: who.uid,
    email: who.email,
    aud: "test-project",
    iat: now,
    auth_time: now,
    exp: now + 3600,
    jti: backend.tokens.size,
    firebase: { sign_in_provider: "password" },
  };
  const token = `${base64Url({ alg: "RS256" })}.${base64Url(payload)}.signature`;
  backend.tokens.set(token, who);

  return token;
}

const userData = (who: Person) => ({
  id: who.userId,
  email: who.email,
  role: who.role,
  createdAt: "2026-01-01T00:00:00.000Z",
});

/** Stands for the personal data in the list of one person. */
const privateText = (who: Person) => `Private request of ${who.email}`;

const listItem = (who: Person) => ({
  id: `request-${who.uid}`,
  status: "SUBMITTED",
  urgency: null,
  category: null,
  reviewReason: null,
  description: privateText(who),
  createdAt: "2026-01-01T00:00:00.000Z",
  unit: {
    id: "unit-1",
    label: "Flat 1",
    propertyName: "Test House",
    propertyAddress: "1 Test Street",
  },
});

/** The data queries of the two areas, each refused to the other role. */
function areaData(who: Person, body: string): Response | null {
  const operation = operationOf(body);
  const needed: Partial<Record<string, UserRole>> = {
    MyMaintenanceRequests: "TENANT",
    MyUnits: "TENANT",
    ManagedMaintenanceRequests: "PROPERTY_MANAGER",
  };
  const role = needed[operation];
  if (!role) return null;
  if (who.role !== role) {
    backend.forbidden.push(`${who.uid} ${operation}`);

    return json({
      data: null,
      errors: [
        {
          message: "Forbidden",
          extensions: { code: "FORBIDDEN", statusCode: 403 },
        },
      ],
    });
  }

  return json({
    data:
      operation === "MyUnits"
        ? { myUnits: [listItem(who).unit] }
        : operation === "MyMaintenanceRequests"
          ? { myMaintenanceRequests: [listItem(who)] }
          : {
              managedMaintenanceRequests: {
                totalCount: 1,
                items: [listItem(who)],
              },
            },
  });
}

/** The name of the GraphQL operation in a request body. */
function operationOf(body: string): string {
  const { query } = JSON.parse(body) as { query: string };

  return /(?:query|mutation)\s+(\w+)/.exec(query)?.[1] ?? "";
}

function identity(action: string, body: string): Response {
  const request = JSON.parse(body) as Record<string, string | undefined>;
  const byEmail = PEOPLE.find(({ email }) => email === request.email);
  const refuse = (message: string) =>
    json({ error: { code: 400, message } }, 400);

  if (action === "signInWithPassword") {
    if (!byEmail || byEmail.password !== request.password) {
      if (backend.enumerationProtection) {
        return refuse("INVALID_LOGIN_CREDENTIALS");
      }

      return refuse(byEmail ? "INVALID_PASSWORD" : "EMAIL_NOT_FOUND");
    }

    return json({
      localId: byEmail.uid,
      email: byEmail.email,
      idToken: issueToken(byEmail),
      refreshToken: `refresh-${byEmail.uid}`,
      expiresIn: "3600",
      registered: true,
    });
  }
  if (action === "sendOobCode") {
    if (!byEmail && !backend.enumerationProtection) {
      return refuse("EMAIL_NOT_FOUND");
    }

    return json({ email: request.email });
  }
  if (action === "lookup") {
    const who = backend.tokens.get(request.idToken ?? "");
    if (!who) return refuse("INVALID_ID_TOKEN");

    return json({
      users: [
        {
          localId: who.uid,
          email: who.email,
          emailVerified: false,
          providerUserInfo: [{ providerId: "password", rawId: who.email }],
          createdAt: "1767225600000",
          lastLoginAt: "1767225600000",
        },
      ],
    });
  }
  throw new Error(`Unknown identity action ${action}`);
}

async function fakeFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const url = input instanceof Request ? input.url : String(input);
  const body = typeof init?.body === "string" ? init.body : "";
  const authorization = new Headers(init?.headers).get("authorization");
  backend.calls.push({ url, body, authorization });

  if (url.startsWith(IDENTITY)) {
    if (backend.firebase) return backend.firebase();

    return identity(url.slice(IDENTITY.length).split("?")[0] ?? "", body);
  }
  if (url.startsWith(TOKEN_URL)) {
    if (backend.firebase) return backend.firebase();
    const refresh = new URLSearchParams(body).get("refresh_token");
    const who = PEOPLE.find(({ uid }) => `refresh-${uid}` === refresh);
    if (!who) return firebaseError("INVALID_REFRESH_TOKEN")();

    return json({
      access_token: issueToken(who),
      id_token: "unused",
      refresh_token: refresh,
      expires_in: "3600",
    });
  }
  if (url === API_URL) {
    const who = backend.tokens.get(authorization?.replace("Bearer ", "") ?? "");
    if (!who) {
      return json({
        data: null,
        errors: [
          {
            message: "Sign in to continue.",
            extensions: { code: "UNAUTHORIZED", statusCode: 401 },
          },
        ],
      });
    }
    const special = backend.api?.(who, body) ?? areaData(who, body);
    if (special) return special;

    return json({
      data: body.includes("syncCurrentUser")
        ? { syncCurrentUser: userData(who) }
        : { me: userData(who) },
    });
  }
  backend.unexpected.push(url);
  throw new TypeError("Failed to fetch");
}

type Layout = ComponentType<{ children: ReactNode }>;
type Page = () => ReactNode;

/** A route as Next.js composes it: the area's layout, with the gate, around the page. */
async function inArea(
  layout: Promise<{ default: Layout }>,
  page: Promise<{ default: Page }>,
): Promise<ComponentType> {
  const [{ default: Area }, { default: Content }] = await Promise.all([
    layout,
    page,
  ]);

  return function Route() {
    return (
      <Area>
        <Content />
      </Area>
    );
  };
}

/** One page load: fresh app modules, so only browser storage survives. */
async function openPage(path: string, extra?: () => Promise<ComponentType>) {
  vi.resetModules();
  const { Providers } = await import("~/providers");
  const pages: Record<string, ComponentType> = {
    "/": (await import("~/app/page")).default,
    "/sign-in": (await import("~/app/sign-in/page")).default,
    "/requests": await inArea(
      import("~/app/requests/layout"),
      import("~/app/requests/page"),
    ),
    "/requests/new": await inArea(
      import("~/app/requests/layout"),
      import("~/app/requests/new/page"),
    ),
    "/manage": await inArea(
      import("~/app/manage/layout"),
      import("~/app/manage/page"),
    ),
  };
  const Extra = extra ? await extra() : null;

  function Site() {
    queryClient = useQueryClient();
    const current = useSyncExternalStore(
      router.subscribe,
      () => router.state.path,
    );
    const Page = pages[current];

    return Page ? <Page /> : <p>No such page</p>;
  }

  router.state.path = path;
  router.state.visited = [path];
  commits = [];
  render(
    <Profiler
      id="site"
      // Every committed screen, also one that is gone a moment later.
      onRender={() => commits.push(document.body.textContent ?? "")}
    >
      <Providers>
        <Site />
        {Extra && <Extra />}
      </Providers>
    </Profiler>,
  );
}

async function closePage() {
  cleanup();
  const { deleteApp, getApps } = await import("firebase/app");
  await Promise.all(getApps().map((app) => deleteApp(app)));
}

async function reload(path: string) {
  await closePage();
  backend.calls = [];
  await openPage(path);
}

const text = () => document.body.textContent ?? "";

const heading = (name: string) =>
  screen.findByRole("heading", { name }, { timeout: 8000 });

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

const click = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));

async function submitSignIn(email: string, password: string) {
  await screen.findByLabelText("Password");
  type("Email address", email);
  type("Password", password);
  click("Sign in");
}

const signInAs = (who: Person) => submitSignIn(who.email, who.password);

const areaOf = (who: Person) =>
  who.role === "TENANT"
    ? TENANT_AREA
    : who.role === "PROPERTY_MANAGER"
      ? MANAGER_AREA
      : NOT_LINKED;

async function signedIn(who: Person) {
  await openPage("/sign-in");
  await signInAs(who);
  await heading(areaOf(who));
}

async function signOutByButton() {
  click("Sign out");
  await screen.findByLabelText("Password");
}

/** Everything the browser keeps for this site. */
function storedSession(): string {
  const stored = [localStorage, sessionStorage].flatMap((storage) =>
    Object.keys(storage).map((key) => `${key}=${storage.getItem(key)}`),
  );

  return stored.join("\n");
}

const apiCalls = () => backend.calls.filter(({ url }) => url === API_URL);

const operations = () => apiCalls().map(({ body }) => operationOf(body));

/** What a page load of this person asks the API for, in order. */
const operationsOf = (who: Person) => [
  "SyncCurrentUser",
  ...(who.role === "TENANT" ? ["MyMaintenanceRequests"] : []),
  ...(who.role === "PROPERTY_MANAGER" ? ["ManagedMaintenanceRequests"] : []),
];

const expectAllAs = async (who: Person) => {
  await waitFor(() => expect(operations()).toEqual(operationsOf(who)));
  expect(apiCalls().map(tokenOwner)).toEqual(operationsOf(who).map(() => who));
};

const tokenOwner = (call: Call) =>
  backend.tokens.get(call.authorization?.replace("Bearer ", "") ?? "");

const cached = () =>
  JSON.stringify(
    queryClient
      .getQueryCache()
      .getAll()
      .map(({ queryKey, state }) => [queryKey, state.data ?? null]),
  );

function deferred() {
  let release: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });

  return { promise, release: () => release() };
}

beforeEach(() => {
  backend = {
    calls: [],
    unexpected: [],
    forbidden: [],
    enumerationProtection: true,
    firebase: null,
    api: null,
    tokens: new Map(),
  };
  vi.stubGlobal("fetch", fakeFetch);
  vi.stubEnv("NEXT_PUBLIC_API_URL", API_URL);
  vi.stubEnv("NEXT_PUBLIC_FIREBASE_API_KEY", "test-api-key");
  vi.stubEnv("NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN", "test-project.example.com");
  vi.stubEnv("NEXT_PUBLIC_FIREBASE_PROJECT_ID", "test-project");
});

afterEach(async () => {
  await closePage();
  localStorage.clear();
  sessionStorage.clear();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  expect(backend.unexpected).toEqual([]);
  expect(backend.forbidden).toEqual([]);
});

describe("signing in and out (AC1)", () => {
  it.each([TENANT, MANAGER, UNLINKED])(
    "lands $email in the area of the role, with the ID token on the request",
    async (who) => {
      await signedIn(who);

      expect(router.state.path).toBe(
        who.role === "TENANT"
          ? "/requests"
          : who.role === "PROPERTY_MANAGER"
            ? "/manage"
            : "/",
      );
      await expectAllAs(who);
    },
  );

  it("is still signed in after a reload, and sends the ID token again", async () => {
    await signedIn(TENANT);
    await reload("/requests");
    await heading(TENANT_AREA);

    expect(router.state.visited).toEqual(["/requests"]);
    // Restored from storage: looked up again, without a password.
    expect(backend.calls.some(({ url }) => url.includes(":lookup"))).toBe(true);
    expect(backend.calls.some(({ url }) => url.includes(":signIn"))).toBe(
      false,
    );
    await expectAllAs(TENANT);
    expect(await screen.findByText(privateText(TENANT))).toBeTruthy();
  });

  it("keeps nothing but browser storage over a reload", async () => {
    await signedIn(TENANT);
    await closePage();
    localStorage.clear();
    await openPage("/requests");
    await screen.findByLabelText("Password");

    expect(router.state.path).toBe("/sign-in");
  });

  it("fetches a new ID token when the stored one has expired", async () => {
    await signedIn(TENANT);
    const first = apiCalls()[0]?.authorization;
    await closePage();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 2 * 60 * 60 * 1000);
    backend.calls = [];
    await openPage("/requests");
    await heading(TENANT_AREA);

    expect(backend.calls.some(({ url }) => url.startsWith(TOKEN_URL))).toBe(
      true,
    );
    await expectAllAs(TENANT);
    for (const { authorization } of apiCalls()) {
      expect(authorization).not.toBe(first);
    }
  });

  it.each([TENANT, MANAGER, UNLINKED])(
    "signs $email out, leaving no session in storage, also after a reload",
    async (who) => {
      await signedIn(who);
      expect(storedSession()).toContain(who.uid);
      await signOutByButton();

      expect(router.state.path).toBe("/sign-in");
      expect(storedSession()).not.toMatch(
        new RegExp(`authUser|${who.uid}|refresh-|eyJ`),
      );
      await reload(who.role === "TENANT" ? "/requests" : "/manage");
      await screen.findByLabelText("Password");
      expect(apiCalls()).toHaveLength(0);
    },
  );
});

describe("a failed sign-in (AC2)", () => {
  async function failedSignIn(email: string, password: string) {
    await openPage("/sign-in");
    await submitSignIn(email, password);
    const alert = await screen.findByRole("alert");

    expect(text()).not.toMatch(TECHNICAL);
    expect(alert.textContent).not.toContain("@");
    expect(router.state.path).toBe("/sign-in");
    expect(storedSession()).not.toContain("authUser");

    return alert.textContent;
  }

  it.each([
    ["a wrong password", TENANT.email, true],
    ["a wrong password", TENANT.email, false],
    ["an unknown address", "nobody@example.com", true],
    ["an unknown address", "nobody@example.com", false],
  ])(
    "answers %s (%s) the same way, enumeration protection %s",
    async (_case, email, isProtected) => {
      backend.enumerationProtection = isProtected;

      await expect(failedSignIn(email, "wrong-password")).resolves.toBe(WRONG);
    },
  );

  it.each([
    [
      "too many attempts",
      "TOO_MANY_ATTEMPTS_TRY_LATER : Access to this account has been temporarily disabled due to many failed login attempts.",
      "Too many attempts. Wait a few minutes and try again.",
    ],
    ["a disabled account", "USER_DISABLED", WRONG],
    ["password sign-in switched off", "PASSWORD_LOGIN_DISABLED", GENERIC],
    [
      "a wrong API key",
      "API key not valid. Please pass a valid API key.",
      GENERIC,
    ],
    [
      "a blocked website",
      "Requests from referer http://localhost:3000 are blocked.",
      GENERIC,
    ],
    ["a project without sign-in", "CONFIGURATION_NOT_FOUND", GENERIC],
  ])("explains %s without technical text", async (_case, code, message) => {
    backend.firebase = firebaseError(code);

    await expect(failedSignIn(TENANT.email, TENANT.password)).resolves.toBe(
      message,
    );
  });

  it("says there is no connection when the request does not get through", async () => {
    backend.firebase = offline;

    await expect(failedSignIn(TENANT.email, TENANT.password)).resolves.toBe(
      NO_CONNECTION,
    );
  });

  it("lets the person try again after a wrong password", async () => {
    await openPage("/sign-in");
    await submitSignIn(TENANT.email, "wrong-password");
    await screen.findByRole("alert");
    await signInAs(TENANT);

    await heading(TENANT_AREA);
  });
});

describe("password reset (AC3)", () => {
  async function askForReset(email: string) {
    await openPage("/sign-in");
    await screen.findByLabelText("Password");
    backend.calls = [];
    click("Forgot password");
    type("Email address", email);
    click("Send link");
    const status = await screen.findByText(SENT);
    await waitFor(() => expect(document.activeElement).toBe(status));
    const request = backend.calls.find(({ url }) =>
      url.includes(":sendOobCode"),
    );

    expect(JSON.parse(request?.body ?? "{}")).toMatchObject({
      requestType: "PASSWORD_RESET",
      email,
    });
    expect(screen.queryByRole("alert")).toBeNull();

    return document.body.innerHTML;
  }

  it.each([true, false])(
    "answers a known and an unknown address alike, enumeration protection %s",
    async (isProtected) => {
      backend.enumerationProtection = isProtected;
      const known = await askForReset(TENANT.email);
      await closePage();
      const unknown = await askForReset("nobody@example.com");

      expect(unknown).toBe(known);
    },
  );
});

describe("areas by role (AC4)", () => {
  const PATHS = ["/", "/requests", "/manage"];
  const cases = PEOPLE.flatMap((who) => PATHS.map((path) => ({ who, path })));

  const forbidden = (who: Person) =>
    [TENANT_AREA, MANAGER_AREA].filter((area) => area !== areaOf(who));

  it.each(cases)(
    "never shows $who.email another area when opening $path",
    async ({ who, path }) => {
      await signedIn(who);
      await reload(path);
      await heading(areaOf(who));

      // The recorder saw the final screen, so it does see headings.
      expect(
        commits.some((screenText) => screenText.includes(areaOf(who))),
      ).toBe(true);
      for (const area of forbidden(who)) {
        expect(
          commits.filter((screenText) => screenText.includes(area)),
        ).toEqual([]);
      }
    },
  );

  it.each(PEOPLE)(
    "never shows $email another area during the sign-in",
    async (who) => {
      await signedIn(who);

      for (const area of forbidden(who)) {
        expect(
          commits.filter((screenText) => screenText.includes(area)),
        ).toEqual([]);
      }
    },
  );

  it.each(PATHS)(
    "shows a signed-out visitor of %s only the sign-in page",
    async (path) => {
      await openPage(path);
      await screen.findByLabelText("Password");

      expect(router.state.path).toBe("/sign-in");
      expect(commits.join()).not.toContain(TENANT_AREA);
      expect(commits.join()).not.toContain(MANAGER_AREA);
      expect(apiCalls()).toHaveLength(0);
    },
  );

  it("keeps a manager away from the tenant's form", async () => {
    await signedIn(MANAGER);
    await reload("/requests/new");
    await heading(MANAGER_AREA);

    expect(commits.join()).not.toContain("Report a problem");
    expect(operations()).not.toContain("MyUnits");
  });

  it("sends a signed-in person away from the sign-in page", async () => {
    await signedIn(MANAGER);
    await reload("/sign-in");
    await heading(MANAGER_AREA);

    expect(router.state.visited).toEqual(["/sign-in", "/", "/manage"]);
    expect(commits.join()).not.toContain("Password");
  });
});

describe("the next person in the same browser (AC5)", () => {
  // privateText contains the email address, so the list data is covered too.
  const expectNothingOf = (who: Person, screens: string[]) => {
    expect(cached()).not.toContain(who.uid);
    expect(cached()).not.toContain(who.userId);
    expect(cached()).not.toContain(who.email);
    expect(screens.filter((shown) => shown.includes(who.email))).toEqual([]);
  };

  it("has nothing of the previous person in the cache or on the screen", async () => {
    await signedIn(TENANT);
    await screen.findByText(privateText(TENANT));
    expect(cached()).toContain(privateText(TENANT));
    await signOutByButton();

    expect(cached()).not.toContain(TENANT.uid);
    expect(screen.getByLabelText<HTMLInputElement>("Email address").value).toBe(
      "",
    );
    commits = [];
    await signInAs(MANAGER);
    await heading(MANAGER_AREA);

    expectNothingOf(TENANT, commits);
    expect(commits.filter((shown) => shown.includes(TENANT_AREA))).toEqual([]);
    expect(cached()).toContain(MANAGER.userId);
  });

  it("does not take over a data request that answers after the next sign-in", async () => {
    const held = deferred();
    let isHeld = false;
    backend.api = (who, body) => {
      if (who !== UNLINKED || !body.includes("query Me")) return null;
      isHeld = true;

      return held.promise.then(() => json({ data: { me: userData(who) } }));
    };
    // A request of the kind later features make, not keyed by the account.
    await openPage("/sign-in", async () => {
      const { useSession } = await import("./use-session");
      const { apiClient } = await import("~/libs/api/client");
      const { MeDocument } = await import("@abriz/types");

      return function Data() {
        const session = useSession();
        const { data } = useQuery({
          queryKey: ["me"],
          queryFn: () => apiClient.request(MeDocument, {}),
          enabled: session.status === "signed-in",
        });

        return <output>{data?.me.email}</output>;
      };
    });
    await signInAs(UNLINKED);
    await heading(NOT_LINKED);
    await waitFor(() => expect(isHeld).toBe(true));
    await signOutByButton();
    commits = [];
    await signInAs(TENANT);
    await heading(TENANT_AREA);
    await screen.findByText(TENANT.email);
    held.release();
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));

    expectNothingOf(UNLINKED, commits);
    expect(document.querySelector("output")?.textContent).toBe(TENANT.email);
  });

  it("does not take over an account that loads after another one signed in", async () => {
    const held = deferred();
    backend.api = (who) =>
      who === TENANT
        ? held.promise.then(() =>
            json({ data: { syncCurrentUser: userData(who) } }),
          )
        : null;
    await openPage("/sign-in");
    await signInAs(TENANT);
    await waitFor(() => expect(apiCalls()).toHaveLength(1));
    // As from another tab: the account changes under the loading page.
    const { getFirebaseAuth } = await import("~/libs/firebase");
    const { signInWithEmailAndPassword } = await import("firebase/auth");
    const auth = getFirebaseAuth();
    if (!auth) throw new Error("Firebase is not set up");
    commits = [];
    await act(() =>
      signInWithEmailAndPassword(auth, MANAGER.email, MANAGER.password),
    );
    await heading(MANAGER_AREA);
    held.release();
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));

    expectNothingOf(TENANT, commits);
    expect(router.state.path).toBe("/manage");
    expect(commits.filter((shown) => shown.includes(TENANT_AREA))).toEqual([]);
  });
});

describe("a backend that fails", () => {
  const failures: [string, () => Promise<Response>, string][] = [
    [
      "cannot verify the session (503)",
      () =>
        Promise.resolve(
          json({
            data: null,
            errors: [
              {
                message: "Could not verify the session.",
                extensions: { code: "SERVICE_UNAVAILABLE", statusCode: 503 },
              },
            ],
          }),
        ),
      "Could not verify the session.",
    ],
    [
      "is behind a proxy that answers 503",
      () => Promise.resolve(new Response("<html></html>", { status: 503 })),
      "Something went wrong. Please try again.",
    ],
    ["cannot be reached", offline, "Could not reach the server."],
  ];

  it.each(failures)(
    "keeps the person signed in when it %s",
    { timeout: 20_000 },
    async (_case, respond, message) => {
      backend.api = () => respond();
      await openPage("/sign-in");
      await signInAs(TENANT);
      await heading(NOT_LOADED);

      expect(screen.getByRole("alert").textContent).toBe(message);
      expect(router.state.path).not.toBe("/sign-in");
      expect(storedSession()).toContain(TENANT.uid);
      expect(commits.join()).not.toContain(TENANT_AREA);
      backend.api = null;
      click("Try again");
      await heading(TENANT_AREA);
    },
  );

  it(
    "keeps the person signed in over a reload without any connection",
    { timeout: 20_000 },
    async () => {
      await signedIn(TENANT);
      await closePage();
      backend.firebase = offline;
      backend.api = () => offline();
      await openPage("/requests");
      await heading(NOT_LOADED);

      expect(screen.getByRole("alert").textContent).toBe(
        "Could not reach the server.",
      );
      expect(router.state.visited).toEqual(["/requests"]);
      expect(storedSession()).toContain(TENANT.uid);
    },
  );
});

describe("without the Firebase settings (AC6)", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_FIREBASE_API_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN", "");
    vi.stubEnv("NEXT_PUBLIC_FIREBASE_PROJECT_ID", "");
  });

  it.each(["/", "/sign-in", "/requests", "/manage"])(
    "says at %s that sign-in is not set up, without any request",
    async (path) => {
      await openPage(path);
      await screen.findByText("Sign-in is not set up on this website yet.");

      expect(router.state.path).toBe("/sign-in");
      expect(screen.queryByRole("textbox")).toBeNull();
      expect(screen.queryByRole("button")).toBeNull();
      expect(backend.calls).toEqual([]);
    },
  );

  // What the build does when it prerenders a page: no window, no settings.
  it.each(["", "sign-in/", "requests/", "manage/"])(
    "renders the page /%s on the server",
    async (folder) => {
      vi.resetModules();
      vi.stubGlobal("window", undefined);
      const { renderToString } = await import("react-dom/server");
      const { Providers } = await import("~/providers");
      const pages = {
        "": async () => (await import("~/app/page")).default,
        "sign-in/": async () => (await import("~/app/sign-in/page")).default,
        "requests/": () =>
          inArea(
            import("~/app/requests/layout"),
            import("~/app/requests/page"),
          ),
        "manage/": () =>
          inArea(import("~/app/manage/layout"), import("~/app/manage/page")),
      };
      const Page = await pages[folder as keyof typeof pages]();

      const html = renderToString(
        <Providers>
          <Page />
        </Providers>,
      );

      expect(html).toContain(
        folder === "sign-in/"
          ? "Sign-in is not set up on this website yet."
          : "Loading",
      );
      expect(backend.calls).toEqual([]);
    },
  );
});
