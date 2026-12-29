import type { RequestStatus, SafetyHazard } from "@abriz/types";

/** The dangers in the tenant's words, most urgent first. */
export const HAZARD_CHOICES: { value: SafetyHazard; label: string }[] = [
  { value: "GAS_LEAK", label: "You smell gas, or gas is leaking" },
  {
    value: "CARBON_MONOXIDE",
    label:
      "A carbon monoxide alarm is sounding, or you suspect carbon monoxide",
  },
  { value: "FIRE", label: "Fire, smoke or a burning smell" },
  {
    value: "ELECTRICAL",
    label:
      "Sparks, an electric shock, exposed wires, or water near electricity",
  },
  {
    value: "STRUCTURAL",
    label: "A ceiling, wall, floor or stairs is collapsing or badly damaged",
  },
  { value: "FLOODING", label: "Water is flooding or pouring in" },
  { value: "SEWAGE", label: "Sewage is coming into the home" },
];

export const STATUS_TEXT: Record<
  RequestStatus,
  { label: string; explanation: string }
> = {
  EMERGENCY: {
    label: "Emergency",
    explanation: "Do not wait for a reply. Follow the safety advice.",
  },
  SUBMITTED: {
    label: "Received",
    explanation: "Your request is saved and waits to be assessed.",
  },
  TRIAGING: {
    label: "Being assessed",
    explanation: "We are assessing your request.",
  },
  NEEDS_INFORMATION: {
    label: "Needs information",
    explanation: "We need more information from you to assess your request.",
  },
  READY_FOR_DISPATCH: {
    label: "Ready to be scheduled",
    explanation: "Your request has been assessed.",
  },
};

const dateTime = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

export const formatDateTime = (value: string) =>
  dateTime.format(new Date(value));

export const missingPhotosText = (count: number) =>
  `${count} ${count === 1 ? "photo is" : "photos are"} not part of this request.`;
