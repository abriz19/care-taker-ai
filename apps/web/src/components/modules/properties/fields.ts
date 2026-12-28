import type { FieldErrors } from "@abriz/shared";

export interface TextField {
  name: string;
  label: string;
  type?: "email" | "tel";
  hint?: string;
  /** Shown for any error of the backend, whose own words are technical. */
  problem: string;
}

/** What is typed, by the name of the field. */
export type Values = Partial<Record<string, string>>;

export const PROPERTY_FIELDS: TextField[] = [
  {
    name: "name",
    label: "Name of the property",
    problem: "Enter a name of 1 to 100 characters.",
  },
  {
    name: "address",
    label: "Address",
    problem: "Enter an address of 1 to 300 characters.",
  },
];

export const UNIT_FIELDS: TextField[] = [
  {
    name: "label",
    label: "Name of the unit",
    hint: "As the tenant knows it, for example “Flat 1”.",
    problem: "Enter a name of 1 to 50 characters.",
  },
];

export const TENANT_FIELDS: TextField[] = [
  {
    name: "name",
    label: "Name of the tenant",
    problem: "Enter a name of 1 to 100 characters.",
  },
  {
    name: "email",
    label: "Email address",
    type: "email",
    problem: "Enter an email address like name@example.com.",
  },
  {
    name: "phone",
    label: "Phone number (optional)",
    type: "tel",
    problem:
      "Enter a phone number of 5 to 30 characters, only digits, spaces and + ( ) - . or leave it empty.",
  },
];

/** The messages for the fields that the backend refused. */
export const toProblems = (
  fields: TextField[],
  fieldErrors: FieldErrors,
): Values =>
  Object.fromEntries(
    fields
      .filter(({ name }) => fieldErrors[name])
      .map(({ name, problem }) => [name, problem]),
  );
