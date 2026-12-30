import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Checkbox } from "./Checkbox";
import { Field } from "./Field";
import { Input } from "./Input";
import { Select } from "./Select";
import { Textarea } from "./Textarea";

const descriptionsOf = (control: HTMLElement) =>
  (control.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent);

describe("Field", () => {
  afterEach(cleanup);

  it.each([
    ["Input", <Input key="control" />],
    ["Textarea", <Textarea key="control" />],
    ["Select", <Select key="control" />],
    ["Checkbox", <Checkbox key="control" />],
  ])("connects label, hint and error to %s", (_name, control) => {
    render(
      <Field label="Name" hint="As on your contract" error="Enter a name">
        {control}
      </Field>,
    );
    const element = screen.getByLabelText("Name");

    expect(descriptionsOf(element)).toEqual([
      "As on your contract",
      "Enter a name",
    ]);
    expect(element.getAttribute("aria-invalid")).toBe("true");
  });

  it("marks nothing invalid without an error", () => {
    render(
      <Field label="Name">
        <Input />
      </Field>,
    );
    const element = screen.getByLabelText("Name");

    expect(element.hasAttribute("aria-invalid")).toBe(false);
    expect(element.hasAttribute("aria-describedby")).toBe(false);
  });

  it("gives every field its own id", () => {
    render(
      <>
        <Field label="First">
          <Input />
        </Field>
        <Field label="Second">
          <Input />
        </Field>
      </>,
    );

    expect(screen.getByLabelText("First").id).not.toBe(
      screen.getByLabelText("Second").id,
    );
  });

  it("leaves a control outside a field as it is", () => {
    render(<Input id="own" aria-label="Alone" />);

    expect(screen.getByLabelText("Alone").id).toBe("own");
  });
});
