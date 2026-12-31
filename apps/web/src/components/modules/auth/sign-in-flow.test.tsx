/**
 * Sign-in from the browser to the wire: the installed Firebase SDK, the real
 * API client, providers, pages and gate. Only HTTP (fetch) is faked, plus the
 * Next.js router. All accounts and settings are invented.
 *
 * jsdom has no IndexedDB, so the SDK stores the session in localStorage.
 */
import { inspect } from "node:util";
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
// A page load in the browser, which jsdom does not have.
vi.mock("~/components/modules/invitation/open-page", () => ({
  openPage: router.replace,
}));

interface Home {
  id: string;
  label: string;
  propertyName: string;
  propertyAddress: string;
}

interface Person {
  uid: string;
  userId: string;
  email: string;
  password: string;
  role: UserRole | null;
  homes: Home[];
  /** Has confirmed the email address. Tokens keep what was true at their issue. */
  isConfirmed: boolean;
}

const FLAT_1: Home = {
  id: "unit-1",
  label: "Flat 1",
  propertyName: "Test House",
  propertyAddress: "1 Test Street",
};

const person = (name: string, role: UserRole | null): Person => ({
  uid: `uid-${name}`,
  userId: `user-${name}`,
  email: `${name}@example.com`,
  password: `${name}-password`,
  role,
  homes: role === "TENANT" ? [FLAT_1] : [],
  isConfirmed: true,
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
const NO_LONGER_VALID =
  "This invitation link is no longer valid. Ask your property manager for a new one.";
const MANAGER_ACCOUNT =
  "This is a property manager account. Use another account to accept the invitation.";
const OTHER_ADDRESS =
  "This invitation was made for another email address. Sign in with that one, or ask your property manager to correct it.";
const TECHNICAL =
  /firebase|auth\/|googleapis|INVALID_|EMAIL_|_NOT_|TOO_MANY|USER_|API key|referer|TypeError|fetch/i;

interface Call {
  url: string;
  body: string;
  authorization: string | null;
}

interface Invitation {
  home: Home;
  acceptedBy: string | null;
  /** The address of the tenant record, when a test cares about it. */
  email?: string;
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
  /** Accounts that a test creates, or changes by accepting an invitation. */
  registered: Person[];
  /** Links by token, each with its home and who used it. */
  invitations: Map<string, Invitation>;
}

let backend: Backend;
let commits: string[];
let queryClient: QueryClient;

const everybody = () => [...backend.registered, ...PEOPLE];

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
    email_verified: who.isConfirmed,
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
  unit: FLAT_1,
});

const apiError = (code: string, statusCode: number, message: string) =>
  json({
    data: null,
    errors: [{ message, extensions: { code, statusCode } }],
  });

const isConfirmedIn = (idToken: string) => {
  const payload = atob(
    (idToken.split(".")[1] ?? "").replaceAll("-", "+").replaceAll("_", "/"),
  );

  return (JSON.parse(payload) as { email_verified: boolean }).email_verified;
};

/**
 * As the backend: only a session with a confirmed address, works once, repeats
 * for the same account, no managers, only the address of the tenant record.
 */
function acceptInvitation(
  who: Person,
  body: string,
  idToken: string,
): Response {
  if (!isConfirmedIn(idToken)) {
    return apiError("FORBIDDEN", 403, "Confirm your email address first.");
  }
  const { variables } = JSON.parse(body) as { variables: { token: string } };
  const invitation = backend.invitations.get(variables.token);
  if (who.role === "PROPERTY_MANAGER") {
    return apiError("CONFLICT", 409, MANAGER_ACCOUNT);
  }
  if (!invitation || ![null, who.uid].includes(invitation.acceptedBy)) {
    return apiError("NOT_FOUND", 404, NO_LONGER_VALID);
  }
  if (invitation.email && invitation.email !== who.email) {
    return apiError("CONFLICT", 409, OTHER_ADDRESS);
  }
  if (!invitation.acceptedBy) who.homes = [...who.homes, invitation.home];
  invitation.acceptedBy = who.uid;
  who.role = "TENANT";

  return json({ data: { acceptInvitation: userData(who) } });
}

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
        ? { myUnits: who.homes }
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
  const byEmail = everybody().find(({ email }) => email === request.email);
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
  if (action === "signUp") {
    if (byEmail) return refuse("EMAIL_EXISTS");
    if ((request.password ?? "").length < 6) {
      return refuse("WEAK_PASSWORD : Password should be at least 6 characters");
    }
    const name = request.email?.split("@")[0] ?? "";
    const created = {
      ...person(name, null),
      password: request.password ?? "",
      isConfirmed: false,
    };
    backend.registered.push(created);

    return json({
      localId: created.uid,
      email: created.email,
      idToken: issueToken(created),
      refreshToken: `refresh-${created.uid}`,
      expiresIn: "3600",
    });
  }
  if (action === "sendOobCode" && request.requestType === "VERIFY_EMAIL") {
    const who = backend.tokens.get(request.idToken ?? "");

    return who ? json({ email: who.email }) : refuse("INVALID_ID_TOKEN");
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
          emailVerified: who.isConfirmed,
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
    const who = everybody().find(({ uid }) => `refresh-${uid}` === refresh);
    if (!who) return firebaseError("INVALID_REFRESH_TOKEN")();

    return json({
      access_token: issueToken(who),
      id_token: "unused",
      refresh_token: refresh,
      expires_in: "3600",
    });
  }
  if (url === API_URL) {
    const idToken = authorization?.replace("Bearer ", "") ?? "";
    const who = backend.tokens.get(idToken);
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
    if (operationOf(body) === "AcceptInvitation") {
      return acceptInvitation(who, body, idToken);
    }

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
    "/invite": (await import("~/app/invite/page")).default,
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
    registered: [],
    invitations: new Map(),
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

// The first test loads the SDK and every page, which alone can take 5 seconds,
// the default limit of a test, on a slow or busy machine.
vi.setConfig({ testTimeout: 20_000 });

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
  it.each(["", "sign-in/", "requests/", "manage/", "invite/"])(
    "renders the page /%s on the server",
    async (folder) => {
      vi.resetModules();
      vi.stubGlobal("window", undefined);
      const { renderToString } = await import("react-dom/server");
      const { Providers } = await import("~/providers");
      const pages = {
        "": async () => (await import("~/app/page")).default,
        "sign-in/": async () => (await import("~/app/sign-in/page")).default,
        "invite/": async () => (await import("~/app/invite/page")).default,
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

describe("an invitation link", () => {
  const TOKEN = "aB3_".repeat(10) + "x-9";
  const FLAT_7: Home = { ...FLAT_1, id: "unit-7", label: "Flat 7" };
  const NEW = person("newcomer", null);
  const CONSOLE = ["log", "info", "warn", "error", "debug"] as const;
  let logged: unknown[][];

  const setAddress = (hash: string) =>
    window.history.replaceState(null, "", `/invite${hash}`);
  const openInvitation = async (hash = `#${TOKEN}`) => {
    setAddress(hash);
    await openPage("/invite");
  };
  const createAccount = async (password = NEW.password) => {
    await screen.findByRole("button", { name: "Create account" });
    type("Email address", NEW.email);
    type("Password", password);
    click("Create account");
  };
  const CONFIRMED = "I have confirmed it";
  /** As the link in the email does, in whatever browser it is opened. */
  const confirmAddress = () => {
    const account = backend.registered.find(({ uid }) => uid === NEW.uid);
    if (!account) throw new Error("No such account");
    account.isConfirmed = true;
  };
  const createConfirmedAccount = async () => {
    await createAccount();
    await screen.findByRole("button", { name: CONFIRMED });
    confirmAddress();
    click(CONFIRMED);
    await acceptButton(NEW);
  };
  const acceptButton = (who: Person) =>
    screen.findByRole("button", { name: `Accept as ${who.email}` });
  const accept = async (who: Person) =>
    fireEvent.click(await acceptButton(who));
  /** A copy, because accepting changes the account. */
  const register = (who: Person) => {
    const copy = { ...who };
    backend.registered.push(copy);

    return copy;
  };
  const identityCalls = (action: string) =>
    backend.calls.filter(({ url }) => url.includes(`accounts:${action}`));

  beforeEach(() => {
    backend.invitations.set(TOKEN, { home: FLAT_7, acceptedBy: null });
    logged = [];
    for (const method of CONSOLE) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        logged.push(args);
      });
    }
  });
  afterEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState(null, "", "/");
    // Whatever a test did, only the one request may carry the token.
    const seen = [
      // An error can carry the request in its cause.
      ...logged.flat().map((value) => inspect(value, { depth: 8 })),
      storedSession(),
      cached(),
      ...backend.calls
        .filter(({ body }) => !body.includes("mutation AcceptInvitation"))
        .map((call) => JSON.stringify(call)),
      ...backend.calls.map(({ url }) => url),
    ];
    expect(seen.filter((value) => String(value).includes(TOKEN))).toEqual([]);
  });

  it("takes a new tenant from the link to a request for the right home", async () => {
    await openInvitation();
    await createConfirmedAccount();
    await accept(NEW);
    await heading(TENANT_AREA);

    expect(operations()).toEqual([
      "SyncCurrentUser",
      "AcceptInvitation",
      "SyncCurrentUser",
      "MyMaintenanceRequests",
    ]);
    expect(window.location.href).not.toContain("#");
    expect(backend.registered).toHaveLength(1);
    act(() => router.replace("/requests/new"));
    expect(await screen.findByText(/Flat 7, Test House/)).toBeTruthy();
  });

  it("adds a home to a tenant who signs in", async () => {
    const tenant = register(TENANT);
    await openInvitation();
    fireEvent.click(
      await screen.findByRole("button", { name: "I already have an account" }),
    );
    await signInAs(tenant);
    await accept(tenant);
    await heading(TENANT_AREA);

    expect(tenant.homes.map(({ label }) => label)).toEqual([
      "Flat 1",
      "Flat 7",
    ]);
  });

  it("leads from an address in use to signing in, with the link kept", async () => {
    const existing = register(NEW);
    await openInvitation();
    await createAccount("another-password");

    expect((await screen.findByRole("alert")).textContent).toContain(
      "There already is an account with this email address.",
    );
    expect(screen.getByLabelText<HTMLInputElement>("Email address").value).toBe(
      NEW.email,
    );
    expect(window.location.hash).toBe(`#${TOKEN}`);
    type("Password", NEW.password);
    click("Sign in");
    await accept(existing);
    await heading(TENANT_AREA);
    expect(backend.registered).toHaveLength(1);
  });

  it("finds the account again when the answer to its creation got lost", async () => {
    await openInvitation();
    // The account is stored, but the SDK cannot finish the sign-in.
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
      (input instanceof Request ? input.url : String(input)).includes(
        "accounts:lookup",
      )
        ? offline()
        : fakeFetch(input, init),
    );
    await createAccount();
    expect((await screen.findByRole("alert")).textContent).toBe(NO_CONNECTION);
    vi.stubGlobal("fetch", fakeFetch);
    await createAccount();
    await screen.findByText(/There already is an account/);
    type("Password", NEW.password);
    click("Sign in");
    await screen.findByRole("button", { name: CONFIRMED });
    confirmAddress();
    click(CONFIRMED);
    await accept(NEW);
    await heading(TENANT_AREA);

    expect(backend.registered).toHaveLength(1);
  });

  const NOT_LOST = "Your invitation is not lost: accept it again on this page.";
  const MAY_BE_LINKED =
    "Your home may already be linked to this account, so accept again with this account before you use another one.";

  it.each([
    ["SyncCurrentUser", "cannot be reached", offline, NOT_LOST],
    ["AcceptInvitation", "cannot be reached", offline, MAY_BE_LINKED],
    [
      "AcceptInvitation",
      "fails",
      () => Promise.resolve(new Response("", { status: 502 })),
      MAY_BE_LINKED,
    ],
    [
      "AcceptInvitation",
      "has no database",
      () =>
        Promise.resolve(
          apiError("SERVICE_UNAVAILABLE", 503, "The database is unavailable."),
        ),
      MAY_BE_LINKED,
    ],
  ])(
    "keeps link and account when %s %s, and works the second time",
    async (operation, _case, respond, advice) => {
      await openInvitation();
      await createConfirmedAccount();
      await acceptButton(NEW);
      backend.api = (_who, body) =>
        operationOf(body) === operation ? respond() : null;
      await accept(NEW);

      const alert = await screen.findByRole("alert");
      expect(alert.textContent).toContain(advice);
      await waitFor(() => expect(document.activeElement).toBe(alert));
      expect(window.location.hash).toBe(`#${TOKEN}`);
      backend.api = null;
      await accept(NEW);
      await heading(TENANT_AREA);
      expect(identityCalls("signUp")).toHaveLength(1);
    },
  );

  it("works again when the answer to a successful accept got lost", async () => {
    await openInvitation();
    await createConfirmedAccount();
    await acceptButton(NEW);
    backend.api = (who, body) => {
      if (operationOf(body) !== "AcceptInvitation") return null;
      acceptInvitation(who, body, issueToken(who));

      return offline();
    };
    await accept(NEW);
    await screen.findByRole("alert");
    backend.api = null;
    await accept(NEW);
    await heading(TENANT_AREA);

    expect(backend.registered[0]?.homes).toEqual([FLAT_7]);
  });

  it.each([
    ["SyncCurrentUser", NOT_LOST],
    ["AcceptInvitation", MAY_BE_LINKED],
  ])(
    "stops waiting when %s is never answered, and sends nothing afterwards",
    async (operation, advice) => {
      await openInvitation();
      await createConfirmedAccount();
      const button = await acceptButton(NEW);
      // As the browser's fetch: silent until it is aborted.
      vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
        typeof init?.body === "string" && init.body.includes(operation)
          ? new Promise((_resolve, reject) => {
              init.signal?.addEventListener("abort", () =>
                reject(new DOMException("Aborted", "AbortError")),
              );
            })
          : fakeFetch(input, init),
      );
      vi.useFakeTimers();
      fireEvent.click(button);
      await act(() => vi.advanceTimersByTimeAsync(29_000));
      expect(screen.getByRole("button", { name: "Accepting…" })).toBeTruthy();
      await act(() => vi.advanceTimersByTimeAsync(1_500));

      expect(screen.getByRole("alert").textContent).toBe(
        `The server did not answer in time. ${advice}`,
      );
      expect(
        screen.getByRole<HTMLButtonElement>("button", {
          name: "Use another account",
        }).disabled,
      ).toBe(false);
      expect(backend.invitations.get(TOKEN)?.acceptedBy).toBeNull();
      vi.useRealTimers();
      vi.stubGlobal("fetch", fakeFetch);
      await accept(NEW);
      await heading(TENANT_AREA);
    },
  );

  it("tells who is no longer signed in to sign in again", async () => {
    await openInvitation();
    await createConfirmedAccount();
    await acceptButton(NEW);
    backend.api = () =>
      Promise.resolve(apiError("UNAUTHORIZED", 401, "Sign in to continue."));
    await accept(NEW);

    expect((await screen.findByRole("alert")).textContent).toBe(
      "Your sign-in is no longer valid. Choose “Use another account” and sign in again. If this keeps happening, contact your property manager or whoever set up your account.",
    );
    expect(window.location.hash).toBe(`#${TOKEN}`);
  });

  const accountText = () =>
    screen.getByText(/You are signed in as/).closest("p");

  it("tells about the step that is left after creating an account", async () => {
    await openInvitation();
    await createConfirmedAccount();
    await acceptButton(NEW);

    await waitFor(() => expect(document.activeElement).toBe(accountText()));
    expect(accountText()?.textContent).toBe(
      `You are signed in as ${NEW.email}. One step is left: accept the invitation to link your home to this account.`,
    );
  });

  it("tells about the step that is left after signing in", async () => {
    const tenant = register(TENANT);
    await openInvitation();
    fireEvent.click(
      await screen.findByRole("button", { name: "I already have an account" }),
    );
    await signInAs(tenant);
    await acceptButton(tenant);

    await waitFor(() => expect(document.activeElement).toBe(accountText()));
  });

  it("accepts nothing for who is signed in already, until the click", async () => {
    await signedIn(TENANT);
    await closePage();
    backend.calls = [];
    await openInvitation();
    await acceptButton(TENANT);

    // The page has just opened: no form had the focus.
    expect(document.activeElement).toBe(document.body);
    expect(text()).toContain(`You are signed in as ${TENANT.email}`);
    expect(apiCalls()).toEqual([]);
  });

  it("lets another person take over on a shared computer", async () => {
    await signedIn(UNLINKED);
    await closePage();
    await openInvitation();
    await acceptButton(UNLINKED);
    backend.calls = [];
    click("Use another account");
    await createConfirmedAccount();
    await accept(NEW);
    await heading(TENANT_AREA);

    expect(backend.invitations.get(TOKEN)?.acceptedBy).toBe(NEW.uid);
    expect(apiCalls().every((call) => tokenOwner(call)?.uid === NEW.uid)).toBe(
      true,
    );
  });

  it("sends nothing when the signed-in account is not the one on the button", async () => {
    await signedIn(TENANT);
    await closePage();
    await openInvitation();
    await acceptButton(TENANT);
    backend.calls = [];
    const { acceptInvitation: acceptAs } =
      await import("~/components/modules/invitation/accept-invitation");

    // The click can come before the page shows that the account has changed.
    await expect(acceptAs(TOKEN, NEW.uid)).resolves.toEqual({
      status: "failed",
      message:
        "Another account is signed in now. Reload the page and check the account.",
    });
    expect(apiCalls()).toEqual([]);
  });

  it("links the account of the click when another one signs in meanwhile", async () => {
    const clicked = register(NEW);
    const held = deferred();
    await openInvitation();
    fireEvent.click(
      await screen.findByRole("button", { name: "I already have an account" }),
    );
    await signInAs(clicked);
    await acceptButton(clicked);
    backend.api = (_who, body) =>
      operationOf(body) === "SyncCurrentUser" && apiCalls().length === 1
        ? held.promise.then(() =>
            json({ data: { syncCurrentUser: userData(clicked) } }),
          )
        : null;
    await accept(clicked);
    await waitFor(() => expect(apiCalls()).toHaveLength(1));
    // As from another tab.
    const { getFirebaseAuth } = await import("~/libs/firebase");
    const { signInWithEmailAndPassword } = await import("firebase/auth");
    const auth = getFirebaseAuth();
    if (!auth) throw new Error("Firebase is not set up");
    await act(() =>
      signInWithEmailAndPassword(auth, UNLINKED.email, UNLINKED.password),
    );
    await acceptButton(UNLINKED);
    held.release();

    await waitFor(() =>
      expect(backend.invitations.get(TOKEN)?.acceptedBy).toBe(clicked.uid),
    );
    const accepting = apiCalls().filter(({ body }) =>
      body.includes("AcceptInvitation"),
    );
    expect(accepting.map(tokenOwner)).toEqual([clicked]);
  });

  it("shows the server's answer for a link that no longer works", async () => {
    backend.invitations.clear();
    await openInvitation();
    await createConfirmedAccount();
    await accept(NEW);

    expect((await screen.findByRole("alert")).textContent).toBe(
      NO_LONGER_VALID,
    );
    expect(router.state.path).toBe("/invite");
    // A new link in the same tab starts afresh.
    backend.invitations.set(TOKEN, { home: FLAT_7, acceptedBy: null });
    const other = TOKEN.replaceAll("a", "c");
    backend.invitations.set(other, { home: FLAT_7, acceptedBy: null });
    act(() => {
      setAddress(`#${other}`);
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(screen.queryByRole("alert")).toBeNull();
    await accept(NEW);
    await heading(TENANT_AREA);
    expect(backend.invitations.get(other)?.acceptedBy).toBe(NEW.uid);
  });

  it("refuses a manager and offers another account", async () => {
    await signedIn(MANAGER);
    await closePage();
    await openInvitation();
    await accept(MANAGER);

    expect((await screen.findByRole("alert")).textContent).toBe(
      MANAGER_ACCOUNT,
    );
    click("Use another account");
    await screen.findByRole("button", { name: "Create account" });
    expect(window.location.hash).toBe(`#${TOKEN}`);
  });

  it("sends one request however often the button is used", async () => {
    await openInvitation();
    await createConfirmedAccount();
    const button = await acceptButton(NEW);
    fireEvent.click(button);
    fireEvent.click(button);
    await heading(TENANT_AREA);

    expect(
      operations().filter((operation) => operation === "AcceptInvitation"),
    ).toHaveLength(1);
  });

  it.each(["", "#", "#short", `#${TOKEN}x`, `#${TOKEN.slice(1)}`])(
    "says that a link ending in %j is incomplete, without any request",
    async (hash) => {
      await openInvitation(hash);
      await heading("This invitation link is incomplete");

      expect(screen.queryByRole("textbox")).toBeNull();
      expect(backend.calls).toEqual([]);
    },
  );

  it("reads a link to which a messenger added something", async () => {
    await openInvitation(`#${TOKEN}&utm_source=mail`);
    await createConfirmedAccount();
    await accept(NEW);

    await heading(TENANT_AREA);
  });

  it("says so when sign-in is not set up", async () => {
    vi.stubEnv("NEXT_PUBLIC_FIREBASE_API_KEY", "");
    vi.stubEnv("NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN", "");
    vi.stubEnv("NEXT_PUBLIC_FIREBASE_PROJECT_ID", "");
    await openInvitation();

    await screen.findByText("Sign-in is not set up on this website yet.");
  });

  it("is not indexed and sends no referrer", async () => {
    const { metadata } = await import("~/app/invite/page");

    expect(metadata).toMatchObject({
      robots: { index: false, follow: false },
      referrer: "no-referrer",
    });
  });

  describe("with an address that is not confirmed", () => {
    const CONFIRM_TEXT = /has to be confirmed before you can accept/;
    const NOT_YET = /is not confirmed yet/;
    const ON_ITS_WAY = /An email with a link is on its way/;
    const MINUTE = /one minute after the last one/;

    const STRANGER = { ...NEW, isConfirmed: false };
    const emails = () =>
      backend.calls.filter(({ body }) => body.includes("VERIFY_EMAIL"));
    const signInHere = async (who: Person) => {
      await openInvitation();
      fireEvent.click(
        await screen.findByRole("button", {
          name: "I already have an account",
        }),
      );
      await signInAs(who);
      await screen.findByRole("button", { name: CONFIRMED });
    };
    const noAccept = () =>
      expect(screen.queryByRole("button", { name: /^Accept/ })).toBeNull();
    const expectAcceptWithFocus = async () => {
      await acceptButton(NEW);
      await waitFor(() => expect(document.activeElement).toBe(accountText()));
    };
    const comeBack = () => fireEvent(window, new Event("focus"));

    it("sends one email after creating the account, with nothing about the link", async () => {
      await openInvitation();
      await createAccount();
      await screen.findByText(ON_ITS_WAY);

      const text_ = screen.getByText(CONFIRM_TEXT);
      expect(text_.textContent).toContain(NEW.email);
      expect(document.activeElement).toBe(text_);
      noAccept();
      expect(emails()).toHaveLength(1);
      expect(
        Object.keys(JSON.parse(emails()[0]?.body ?? "{}") as object).filter(
          (key) => key !== "clientType",
        ),
      ).toEqual(["requestType", "idToken"]);
      expect(apiCalls()).toEqual([]);
    });

    it("explains the way back, and that the link is checked afterwards", async () => {
      await openInvitation();
      await createAccount();
      await screen.findByText(ON_ITS_WAY);

      expect(text()).toContain("come back to this tab");
      expect(text()).toContain("on another device");
      expect(text()).toContain("spam folder");
      expect(text()).toMatch(/has expired.*new link/);
      expect(text()).toContain(
        "If you get such an email without asking for it on this page, do not click the link.",
      );
    });

    it("sends no email by itself to who signs in, only when asked", async () => {
      register(STRANGER);
      await signInHere(NEW);
      expect(emails()).toEqual([]);
      click("Send the email");

      await screen.findByText(ON_ITS_WAY);
      expect(emails()).toHaveLength(1);
    });

    it("says calmly that the address is not confirmed yet", async () => {
      await openInvitation();
      await createAccount();
      await screen.findByText(ON_ITS_WAY);
      click(CONFIRMED);

      expect((await screen.findByText(NOT_YET)).closest("[role=status]")).toBe(
        screen.getByRole("status"),
      );
      expect(screen.queryByRole("alert")).toBeNull();
      noAccept();
    });

    it("offers to accept once confirmed, with a new token and no accepting by itself", async () => {
      await openInvitation();
      await createAccount();
      await screen.findByText(ON_ITS_WAY);
      confirmAddress();
      click(CONFIRMED);
      await expectAcceptWithFocus();

      expect(apiCalls()).toEqual([]);
      // Asked for before the button to accept is there.
      expect(
        backend.calls.filter(({ url }) => url.startsWith(TOKEN_URL)),
      ).toHaveLength(1);
      await accept(NEW);
      await heading(TENANT_AREA);
      expect(emails()).toHaveLength(1);
    });

    it("notices the confirmation when the person comes back to the tab", async () => {
      await openInvitation();
      await createAccount();
      await screen.findByText(ON_ITS_WAY);
      comeBack();
      await waitFor(() => expect(identityCalls("lookup")).toHaveLength(2));
      await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
      // Nobody asked, so nothing is said.
      expect(screen.queryByText(NOT_YET)).toBeNull();
      noAccept();
      confirmAddress();
      comeBack();

      await expectAcceptWithFocus();
      expect(apiCalls()).toEqual([]);
    });

    it("notices the confirmation when a phone shows the page again", async () => {
      const visibility = vi.spyOn(document, "visibilityState", "get");
      const change = (state: DocumentVisibilityState) => {
        visibility.mockReturnValue(state);
        fireEvent(document, new Event("visibilitychange"));
      };
      try {
        await openInvitation();
        await createAccount();
        await screen.findByText(ON_ITS_WAY);
        confirmAddress();
        const before = identityCalls("lookup").length;
        change("hidden");
        await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
        expect(identityCalls("lookup")).toHaveLength(before);
        noAccept();
        change("visible");

        await expectAcceptWithFocus();
        expect(apiCalls()).toEqual([]);
      } finally {
        visibility.mockRestore();
      }
    });

    it("answers a click that comes together with coming back", async () => {
      await openInvitation();
      await createAccount();
      await screen.findByText(ON_ITS_WAY);
      comeBack();
      click(CONFIRMED);

      expect(await screen.findByText(NOT_YET)).toBeTruthy();
    });

    it("sends the email again only after a minute, and says so", async () => {
      await openInvitation();
      await createAccount();
      vi.useFakeTimers();
      // Sent again from here on the fake clock.
      await act(() => vi.advanceTimersByTimeAsync(100));
      const again = () =>
        screen.getByRole("button", { name: "Send the email again" });
      expect(screen.getByText(MINUTE)).toBeTruthy();
      expect(again().getAttribute("aria-disabled")).toBe("true");
      fireEvent.click(again());
      await act(() => vi.advanceTimersByTimeAsync(58_000));
      fireEvent.click(again());
      expect(emails()).toHaveLength(1);

      await act(() => vi.advanceTimersByTimeAsync(3_000));
      expect(screen.queryByText(MINUTE)).toBeNull();
      expect(again().getAttribute("aria-disabled")).toBe("false");
      fireEvent.click(again());
      await act(() => vi.advanceTimersByTimeAsync(100));
      expect(emails()).toHaveLength(2);
    });

    it.each([
      [
        "too many emails",
        firebaseError("TOO_MANY_ATTEMPTS_TRY_LATER"),
        "Too many attempts. Wait a few minutes and try again.",
      ],
      ["no connection", offline, NO_CONNECTION],
      [
        "anything else",
        firebaseError("QUOTA_EXCEEDED"),
        "Sending the email did not work. Please try again later.",
      ],
    ])(
      "explains %s, and lets the person try again",
      async (_case, respond, message) => {
        register(STRANGER);
        await signInHere(NEW);
        backend.firebase = respond;
        click("Send the email");

        expect((await screen.findByRole("alert")).textContent).toBe(message);
        expect(text()).not.toMatch(TECHNICAL);
        backend.firebase = null;
        click("Send the email");
        await screen.findByText(ON_ITS_WAY);
        expect(screen.queryByRole("alert")).toBeNull();
      },
    );

    it("explains a check that did not work", async () => {
      register(STRANGER);
      await signInHere(NEW);
      backend.firebase = offline;
      click(CONFIRMED);

      expect((await screen.findByRole("alert")).textContent).toBe(
        NO_CONNECTION,
      );
      noAccept();
    });

    it("accepts on another device, where the person signs in", async () => {
      await openInvitation();
      await createAccount();
      await screen.findByText(ON_ITS_WAY);
      await closePage();
      localStorage.clear();
      confirmAddress();
      await openInvitation();
      fireEvent.click(
        await screen.findByRole("button", {
          name: "I already have an account",
        }),
      );
      await signInAs(NEW);
      await accept(NEW);

      await heading(TENANT_AREA);
    });

    it("accepts after a reload, although the stored token is older than the confirmation", async () => {
      await openInvitation();
      await createAccount();
      await screen.findByText(ON_ITS_WAY);
      await closePage();
      confirmAddress();
      await openInvitation();
      await accept(NEW);

      await heading(TENANT_AREA);
    });

    it("leads the tenant into an account that a stranger had registered", async () => {
      const account = register({ ...STRANGER, password: "of-the-stranger" });
      await openInvitation();
      await createAccount();
      const notice = await screen.findByRole("alert");
      expect(notice.textContent).toContain("Forgot password");
      click("Forgot password");
      click("Send link");
      await screen.findByText(SENT);
      // On Firebase's page. It may leave the address unconfirmed.
      account.password = NEW.password;
      click("Back to sign in");
      await signInAs(NEW);
      await screen.findByRole("button", { name: CONFIRMED });
      expect(emails()).toEqual([]);
      click("Send the email");
      await screen.findByText(ON_ITS_WAY);
      confirmAddress();
      click(CONFIRMED);
      await accept(NEW);

      await heading(TENANT_AREA);
    });

    it("goes back to the confirmation when the backend asks for it", async () => {
      await openInvitation();
      await createConfirmedAccount();
      backend.api = (_who, body) =>
        operationOf(body) === "AcceptInvitation"
          ? Promise.resolve(
              apiError("FORBIDDEN", 403, "Confirm your email address first."),
            )
          : null;
      await accept(NEW);

      const shown = await screen.findByText(CONFIRM_TEXT);
      await waitFor(() => expect(document.activeElement).toBe(shown));
      expect(text()).not.toContain("accept it again");
      // The one after creating the account, and no other by itself.
      expect(emails()).toHaveLength(1);
    });

    it("does not send a confirmed person back and forth", async () => {
      const refusal = "Your account is not set up yet.";
      await openInvitation();
      await createConfirmedAccount();
      backend.api = (_who, body) =>
        operationOf(body) === "AcceptInvitation"
          ? Promise.resolve(apiError("FORBIDDEN", 403, refusal))
          : null;
      await accept(NEW);
      fireEvent.click(await screen.findByRole("button", { name: CONFIRMED }));
      await accept(NEW);

      expect((await screen.findByRole("alert")).textContent).toBe(refusal);
      expect(screen.queryByText(CONFIRM_TEXT)).toBeNull();
      await accept(NEW);
      expect((await screen.findByRole("alert")).textContent).toBe(refusal);
      click("Use another account");
      await screen.findByRole("button", { name: "Create account" });
    });

    it("lets the person use another account", async () => {
      await openInvitation();
      await createAccount();
      await screen.findByRole("button", { name: CONFIRMED });
      click("Use another account");

      await screen.findByRole("button", { name: "Create account" });
      expect(window.location.hash).toBe(`#${TOKEN}`);
    });
  });

  it("shows that the invitation is for another address, as a final answer", async () => {
    backend.invitations.set(TOKEN, {
      home: FLAT_7,
      acceptedBy: null,
      email: "invited@example.com",
    });
    await openInvitation();
    await createConfirmedAccount();
    await accept(NEW);

    expect((await screen.findByRole("alert")).textContent).toBe(OTHER_ADDRESS);
    expect(text()).not.toContain("invited@example.com");
    click("Use another account");
    await screen.findByRole("button", { name: "Create account" });
  });
});

describe("a session that no longer counts, after accepting elsewhere", () => {
  const SIGN_IN_AGAIN = "Please sign in again";
  const SIGN_IN_AGAIN_BUTTON = "Sign in again";
  const NOT_VALID = "Your sign-in is no longer valid.";
  const refuseAll = () =>
    Promise.resolve(apiError("UNAUTHORIZED", 401, "Sign in to continue."));

  it("asks to sign in again at the next page load, once and without a loop", async () => {
    await signedIn(TENANT);
    await closePage();
    backend.calls = [];
    backend.api = refuseAll;
    await openPage("/requests");
    await heading(SIGN_IN_AGAIN);

    expect(screen.getByRole("alert").textContent).toContain(NOT_VALID);
    expect(screen.getAllByRole("button")).toHaveLength(1);
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(operations()).toEqual(["SyncCurrentUser"]);
    expect(router.state.visited).toEqual(["/requests"]);
    backend.api = null;
    click(SIGN_IN_AGAIN_BUTTON);
    await screen.findByLabelText("Password");
    expect(router.state.path).toBe("/sign-in");
    await signInAs(TENANT);
    await heading(TENANT_AREA);
  });

  it("asks to sign in again on a page that is open already", async () => {
    await signedIn(TENANT);
    backend.calls = [];
    backend.api = refuseAll;
    await act(() => queryClient.refetchQueries({ queryKey: ["my-requests"] }));

    expect(await screen.findByText(NOT_VALID)).toBeTruthy();
    // The page stays, with what somebody may have typed there.
    expect(screen.getByRole("heading", { name: TENANT_AREA })).toBeTruthy();
    expect(operations()).toEqual(["MyMaintenanceRequests"]);
    backend.api = null;
    click(SIGN_IN_AGAIN_BUTTON);
    await signInAs(TENANT);
    await heading(TENANT_AREA);
  });
});
