import {
  focusManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@abriz/shared";
import {
  AnswerClarificationsDocument,
  MyMaintenanceRequestsDocument,
  type AnswerClarificationsInput,
  type RequestStatus,
  type TenantRequestFieldsFragment,
} from "@abriz/types";

import { showOnScreen } from "./late-emergency";
import { MyRequests } from "./MyRequests";
import { RequestDetail } from "./RequestDetail";

const fake = vi.hoisted(() => ({ push: vi.fn(), request: vi.fn() }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: fake.push }),
}));
vi.mock("~/libs/firebase", () => ({
  getFirebaseAuth: () => ({ currentUser: { uid: "uid-tenant" } }),
}));
vi.mock("~/libs/api/client", () => ({ apiClient: { request: fake.request } }));

const GAS = {
  id: "q-gas",
  question: "Have you noticed a smell of gas?",
  kind: "YES_NO",
  answer: null,
} as const;
const WHERE = {
  id: "q-where",
  question: "Where is the problem?",
  kind: "TEXT",
  answer: null,
} as const;

const stored = (
  status: RequestStatus,
  change: Partial<TenantRequestFieldsFragment> = {},
): TenantRequestFieldsFragment => ({
  id: "request-1",
  status,
  unit: {
    id: "unit-1",
    label: "Flat 1",
    propertyName: "Test House",
    propertyAddress: "1 Test Street",
  },
  description: "The tap drips.",
  photos: [],
  visitWindows: [],
  permissionToEnter: true,
  contactName: "Test Tenant",
  contactPhone: "555 0100",
  safetyGuidance:
    status === "EMERGENCY"
      ? [{ title: "Possible gas leak", steps: ["Leave the building now."] }]
      : [],
  openQuestions: status === "NEEDS_INFORMATION" ? [GAS, WHERE] : [],
  createdAt: "2030-01-01T09:00:00.000Z",
  updatedAt: "2030-01-01T09:00:00.000Z",
  ...change,
});
const later = (status: RequestStatus, hour = "10") =>
  stored(status, { updatedAt: `2030-01-01T${hour}:00:00.000Z` });

type Answer = () => Promise<TenantRequestFieldsFragment>;

const sent: AnswerClarificationsInput[] = [];
const server = { current: stored("NEEDS_INFORMATION") };

/** `answers` are used in order, one per send. */
const open = async (answers: Answer[] = [], id = "request-1") => {
  fake.request.mockImplementation(
    async (
      document: unknown,
      variables: { input: AnswerClarificationsInput },
    ) => {
      if (document !== AnswerClarificationsDocument) {
        return { myMaintenanceRequest: server.current };
      }
      sent.push(variables.input);
      const answer =
        answers.shift() ?? (() => Promise.resolve(stored("TRIAGING")));
      const request = await answer();
      server.current = request;

      return { answerClarifications: request };
    },
  );
  const view = render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <RequestDetail id={id} />
    </QueryClientProvider>,
  );
  await wait(100);

  return view;
};

const wait = (milliseconds: number) =>
  act(() => vi.advanceTimersByTimeAsync(milliseconds));
const held = () => {
  let give: (request: TenantRequestFieldsFragment) => void = () => undefined;
  const promise = new Promise<TenantRequestFieldsFragment>((resolve) => {
    give = resolve;
  });

  return { answer: () => promise, give };
};
const refusal = (
  message: string,
  fieldErrors?: Record<string, string[]>,
): Answer => {
  return () =>
    Promise.reject(new ApiError("request", message, { fieldErrors }));
};

const where = () =>
  screen.getByRole<HTMLTextAreaElement>("textbox", {
    name: "Where is the problem?",
  });
const type = (value: string) =>
  fireEvent.change(where(), { target: { value } });
const choose = (name: string) =>
  fireEvent.click(screen.getByRole("radio", { name }));
const sendButton = () =>
  screen.getByRole<HTMLButtonElement>("button", {
    name: /Send answers|Sending/,
  });
const send = async () => {
  fireEvent.click(sendButton());
  await wait(100);
};
const form = () =>
  screen.queryByRole("form", { name: "Questions about your request" });
const guidance = () =>
  screen.queryByRole("region", { name: "Emergency: read this now" });
const describedBy = (element: HTMLElement) =>
  (element.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent);
const focused = () => document.activeElement?.textContent;

const NOT_PART =
  "What you changed after pressing Send has not reached anybody yet. If you added a danger, press “Send answers” again to report it.";

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  sent.length = 0;
  server.current = stored("NEEDS_INFORMATION");
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the tenant's questions", () => {
  it("says that information is missing and asks all open questions", async () => {
    await open();

    expect(screen.getByText("Needs information")).toBeTruthy();
    expect(
      screen.getByText(
        "We need more information from you to assess your request.",
      ),
    ).toBeTruthy();
    expect(
      screen.getByRole("group", { name: "Have you noticed a smell of gas?" }),
    ).toBeTruthy();
    const choices = screen.getAllByRole<HTMLInputElement>("radio");
    expect(choices.map(({ value }) => value)).toEqual([
      "YES",
      "NO",
      "NOT_SURE",
    ]);
    expect(choices.some(({ checked }) => checked)).toBe(false);
    expect(describedBy(where())).toContain("Up to 500 characters.");
    expect(
      screen.getByRole("complementary", { name: "Emergency advice" }),
    ).toBeTruthy();
  });

  it("sends a danger next to a missing answer and shows the guidance", async () => {
    await open([() => Promise.resolve(later("EMERGENCY"))]);
    choose("Yes");
    await send();

    expect(sent[0]).toEqual({
      requestId: "request-1",
      answers: [
        { clarificationId: "q-gas", answer: "YES" },
        { clarificationId: "q-where", answer: "" },
      ],
    });
    expect(document.activeElement).toBe(guidance());
    expect(screen.getByText("Leave the building now.")).toBeTruthy();
    expect(form()).toBeNull();
  });

  it("shows what is missing at the questions and focuses the first", async () => {
    await open([
      refusal("Answer with YES, NO or NOT_SURE.", {
        "answers.0.answer": ["Answer with YES, NO or NOT_SURE."],
        "answers.1.answer": ["Answer with 1 to 500 characters."],
      }),
    ]);
    await send();

    const radio = screen.getByRole("radio", { name: "Yes" });
    expect(document.activeElement).toBe(radio);
    expect(describedBy(radio)).toContain("Choose Yes, No or Not sure.");
    expect(describedBy(where())).toContain("Answer this question.");
  });

  it.each([
    ["x".repeat(501), "Use at most 500 characters."],
    ["Kitchen \u0007", "The answer contains characters that are not allowed."],
  ])("says what is wrong with a text answer", async (text, message) => {
    await open([
      refusal("refused", {
        "answers.1.answer": [
          "The answer contains characters that are not allowed.",
        ],
      }),
    ]);
    choose("No");
    type(text);
    await send();

    expect(describedBy(where())).toContain(message);
    expect(document.activeElement).toBe(where());
    expect(where().value).toBe(text);
  });

  it("says after the answers that the request is being assessed", async () => {
    await open();
    choose("No");
    type("The kitchen.");
    await send();

    expect(focused()).toBe("Your answers are saved.");
    expect(screen.getByText("We are assessing your request.")).toBeTruthy();
    expect(form()).toBeNull();
  });

  it("keeps the answers and says that sending again is safe", async () => {
    await open([
      () =>
        Promise.reject(new ApiError("network", "Could not reach the server.")),
    ]);
    choose("No");
    type("The kitchen.");
    await send();

    expect(focused()).toContain("Sending the same answers again is safe.");
    expect(where().value).toBe("The kitchen.");
    await send();

    expect(sent[1]).toEqual(sent[0]);
    expect(screen.getByText("Your answers are saved.")).toBeTruthy();
  });

  it("gives up after 30 seconds and still takes the late answer", async () => {
    const first = held();
    await open([first.answer]);
    choose("No");
    type("The kitchen.");
    await send();
    fireEvent.click(sendButton());
    expect(sendButton().disabled).toBe(true);
    await wait(30_000);

    expect(sent).toHaveLength(1);
    expect(sendButton().disabled).toBe(false);
    expect(screen.getByText(/could not confirm/)).toBeTruthy();

    first.give(later("TRIAGING"));
    await wait(100);

    expect(screen.queryByText(/could not confirm/)).toBeNull();
    expect(screen.getByText("Your answers are saved.")).toBeTruthy();
  });

  it("keeps what was changed while sending, and the focus in it", async () => {
    const first = held();
    await open([first.answer]);
    choose("No");
    type("The kitchen.");
    await send();
    where().focus();
    type("The kitchen. It smells of gas.");
    first.give(later("TRIAGING"));
    await wait(100);

    expect(where().value).toBe("The kitchen. It smells of gas.");
    expect(document.activeElement).toBe(where());
    const announced = screen.getByText(new RegExp(NOT_PART));
    expect(announced.closest('[role="status"]')).toBeTruthy();
    // It can go out, and the backend answers a danger in it with guidance.
    expect(sendButton().disabled).toBe(false);
  });

  /** The first send is given up on, then the answers go out again. */
  const sendTwice = async (changed?: string) => {
    const first = held();
    const second = held();
    await open([first.answer, second.answer]);
    choose("No");
    type("The kitchen.");
    await send();
    await wait(30_000);
    if (changed) type(changed);
    await send();

    return { first, second };
  };

  it.each(["first", "second"])(
    "claims no change when the %s send of the same answers is answered first",
    async (which) => {
      const { first, second } = await sendTwice();
      const [now, then] = which === "first" ? [first, second] : [second, first];
      now.give(later("TRIAGING"));
      await wait(100);
      then.give(later("TRIAGING"));
      await wait(100);

      expect(screen.getByText("Your answers are saved.")).toBeTruthy();
      expect(screen.queryByText(/What you changed/)).toBeNull();
    },
  );

  it.each(["first", "second"])(
    "keeps the emergency and its focus when the %s send is answered first",
    async (which) => {
      const { first, second } = await sendTwice();
      // The second send's answer is the newer one, and the emergency.
      const older = () => first.give(later("TRIAGING", "10"));
      const newer = () => second.give(later("EMERGENCY", "11"));
      const [now, then] = which === "first" ? [older, newer] : [newer, older];
      now();
      await wait(100);
      then();
      await wait(100);

      expect(
        screen.getByText("Your request is marked as an emergency."),
      ).toBeTruthy();
      expect(screen.queryByText(/Your answers are saved/)).toBeNull();
      expect(document.activeElement).toBe(guidance());
    },
  );

  it("drops the words about a change once the change has arrived", async () => {
    const { first, second } = await sendTwice("The kitchen. It smells of gas.");
    first.give(later("EMERGENCY", "10"));
    await wait(100);
    expect(screen.getByText(/has not reached anybody/)).toBeTruthy();
    second.give(later("EMERGENCY", "11"));
    await wait(100);

    expect(screen.queryByText(/has not reached anybody/)).toBeNull();
    expect(
      screen.getByText("Your request is marked as an emergency."),
    ).toBeTruthy();
  });

  it("does not move the focus when choosing an answer clears an error", async () => {
    await open([
      refusal("refused", {
        "answers.0.answer": ["Choose."],
        "answers.1.answer": ["Answer."],
      }),
    ]);
    await send();
    // Safari does not give a clicked radio button the focus.
    (document.activeElement as HTMLElement).blur();
    choose("No");
    await wait(100);

    expect(document.activeElement).toBe(document.body);
  });

  it("stops the text field at what the backend takes", async () => {
    await open();

    expect(where().maxLength).toBe(2000);
  });

  it("announces that the request changed, without moving the focus", async () => {
    await open();
    type("Under the sink");
    where().focus();
    const region = form()?.querySelector('[role="status"]');
    expect(region?.textContent).toBe("");
    server.current = later("READY_FOR_DISPATCH");
    await wait(30_000);

    expect(region?.textContent).toContain("these questions are no longer open");
    expect(document.activeElement).toBe(where());
  });

  it("lists another report once, with all the advice of its answers", async () => {
    await open([], "request-2");
    const other = (title: string) =>
      stored("EMERGENCY", {
        safetyGuidance: [{ title, steps: [`Step for ${title}.`] }],
      });
    act(() => {
      showOnScreen(other("Possible fire"));
    });
    act(() => {
      showOnScreen(other("Sewage in the home"));
    });

    expect(
      screen.getAllByRole("link", { name: "View that report" }),
    ).toHaveLength(1);
    expect(screen.getByText("Step for Possible fire.")).toBeTruthy();
    expect(screen.getByText("Step for Sewage in the home.")).toBeTruthy();
  });

  it("offers the next round to a tenant who changed answers while sending", async () => {
    const first = held();
    await open([first.answer]);
    choose("No");
    type("The kitchen.");
    await send();
    type("The kitchen, by the window.");
    first.give(
      stored("NEEDS_INFORMATION", {
        updatedAt: "2030-01-01T10:00:00.000Z",
        openQuestions: [{ ...WHERE, id: "q-new", question: "Since when?" }],
      }),
    );
    await wait(100);
    fireEvent.click(
      screen.getByRole("button", { name: "Show the new questions" }),
    );

    expect(screen.getByRole("textbox", { name: "Since when?" })).toBeTruthy();
  });

  it("keeps what is typed when a check brings a new state", async () => {
    await open();
    type("Under the sink");
    server.current = later("READY_FOR_DISPATCH");
    await wait(30_000);

    expect(screen.getByText("Ready to be scheduled")).toBeTruthy();
    expect(where().value).toBe("Under the sink");
    expect(screen.getByText(/these questions are no longer open/)).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Show the new questions" }),
    ).toBeNull();
  });

  it("offers new questions that replace those being answered", async () => {
    await open();
    type("Under the sink");
    server.current = stored("NEEDS_INFORMATION", {
      updatedAt: "2030-01-01T10:00:00.000Z",
      openQuestions: [{ ...WHERE, id: "q-new", question: "Since when?" }],
    });
    await wait(30_000);

    expect(where().value).toBe("Under the sink");
    fireEvent.click(
      screen.getByRole("button", { name: "Show the new questions" }),
    );

    expect(screen.getByRole("textbox", { name: "Since when?" })).toBeTruthy();
    expect(document.activeElement).toBe(form());
  });

  it("drops the form when the state changes and nothing was typed", async () => {
    await open();
    server.current = later("READY_FOR_DISPATCH");
    await wait(30_000);

    expect(form()).toBeNull();
  });

  it("says why answers were refused, loads again and keeps them", async () => {
    await open([
      () => {
        server.current = later("TRIAGING");

        return Promise.reject(
          new ApiError("request", "This request no longer needs answers."),
        );
      },
    ]);
    choose("No");
    type("The kitchen.");
    await send();

    expect(focused()).toBe(
      "Your answers were not saved. This request no longer needs answers.",
    );
    expect(screen.getByText("Being assessed")).toBeTruthy();
    expect(where().value).toBe("The kitchen.");
  });

  it("shows the guidance when a late answer holds a danger", async () => {
    await open([() => Promise.resolve(later("EMERGENCY", "11"))]);
    choose("Yes");
    server.current = later("READY_FOR_DISPATCH");
    await wait(30_000);
    expect(screen.getByText("Ready to be scheduled")).toBeTruthy();
    await send();

    expect(document.activeElement).toBe(guidance());
    expect(screen.getByText("Leave the building now.")).toBeTruthy();
    expect(
      screen.getByText("Your request is marked as an emergency."),
    ).toBeTruthy();
    expect(screen.queryByText("Your answers are saved.")).toBeNull();
  });

  it("loads the new questions when these have changed", async () => {
    await open([
      () => {
        server.current = stored("NEEDS_INFORMATION", {
          updatedAt: "2030-01-01T10:00:00.000Z",
          openQuestions: [{ ...WHERE, id: "q-new", question: "Since when?" }],
        });

        return Promise.reject(
          new ApiError("request", "Answer every open question.", {
            fieldErrors: { answers: ["Answer every open question."] },
          }),
        );
      },
    ]);
    choose("No");
    type("The kitchen.");
    await send();

    expect(screen.getByText(/the questions have changed/)).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Since when?" })).toBeTruthy();
  });

  it("keeps a newer emergency when an older answer arrives late", async () => {
    const first = held();
    await open([first.answer, () => Promise.resolve(later("EMERGENCY", "11"))]);
    choose("No");
    type("The kitchen.");
    await send();
    await wait(30_000);
    choose("Yes");
    await send();
    expect(guidance()).toBeTruthy();

    first.give(later("TRIAGING", "10"));
    await wait(100);

    expect(guidance()).toBeTruthy();
    expect(screen.getByText("Leave the building now.")).toBeTruthy();
  });

  it("takes who left the page to the guidance of a late emergency", async () => {
    const first = held();
    const view = await open([first.answer]);
    choose("Yes");
    await send();
    view.unmount();
    first.give(later("EMERGENCY"));
    await wait(100);

    expect(fake.push).toHaveBeenCalledWith("/requests/request-1");
  });

  it("shows the emergency of another report without leaving the page", async () => {
    const first = held();
    const view = await open([first.answer]);
    choose("Yes");
    await send();
    view.unmount();
    server.current = stored("EMERGENCY", {
      id: "request-2",
      safetyGuidance: [
        { title: "Possible fire", steps: ["Close the door behind you."] },
      ],
    });
    await open([], "request-2");
    first.give(later("EMERGENCY"));
    await wait(100);

    expect(fake.push).not.toHaveBeenCalled();
    expect(screen.getByText("Close the door behind you.")).toBeTruthy();
    expect(screen.getByText("Leave the building now.")).toBeTruthy();
    expect(document.activeElement).toBe(guidance());
    expect(
      screen
        .getByRole("link", { name: "View that report" })
        .getAttribute("href"),
    ).toBe("/requests/request-1");
  });
});

describe("the tenant's list", () => {
  const openList = async (...statuses: RequestStatus[]) => {
    const list = { current: statuses };
    fake.request.mockImplementation(() =>
      Promise.resolve({
        myMaintenanceRequests: list.current.map((status, index) =>
          stored(status, { id: `request-${index + 1}` }),
        ),
      }),
    );
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MyRequests />
      </QueryClientProvider>,
    );
    await wait(100);

    return list;
  };

  it("leads to the questions of a request that needs information", async () => {
    await openList("NEEDS_INFORMATION");

    const link = screen.getByRole("link", { name: /Answer the questions/ });
    expect(link.textContent).toContain("Needs information");
    expect(link.getAttribute("href")).toBe("/requests/request-1");
  });

  it("checks every 30 seconds and puts an emergency at the top", async () => {
    const list = await openList("SUBMITTED", "TRIAGING");
    expect(screen.queryByText(/Read the safety advice/)).toBeNull();

    list.current = ["SUBMITTED", "EMERGENCY"];
    await wait(30_000);

    const [first] = screen.getAllByRole("link");
    expect(first?.textContent).toBe(
      "Read the safety advice for: The tap drips.",
    );
    expect(first?.getAttribute("href")).toBe("/requests/request-2");
    expect(first?.closest('[role="alert"]')).toBeTruthy();
  });

  it("does not check while the page is hidden", async () => {
    await openList("SUBMITTED");
    act(() => focusManager.setFocused(false));
    await wait(120_000);

    expect(
      fake.request.mock.calls.filter(
        ([document]) => document === MyMaintenanceRequestsDocument,
      ),
    ).toHaveLength(1);
    act(() => focusManager.setFocused(undefined));
  });
});
