import type {
  ActivityType,
  MaintenanceCategory,
  RequestStatus,
  ReviewReason,
  SafetyHazard,
  TriageConfidence,
  Urgency,
} from "@abriz/types";

export const STATUS_LABELS: Record<RequestStatus, string> = {
  EMERGENCY: "Emergency",
  TRIAGING: "Being assessed",
  SUBMITTED: "Submitted",
  NEEDS_INFORMATION: "Needs information",
  READY_FOR_DISPATCH: "Ready for dispatch",
};

export const URGENCY_LABELS: Record<Urgency, string> = {
  EMERGENCY: "Emergency",
  URGENT: "Urgent",
  ROUTINE: "Routine",
};

export const CATEGORY_LABELS: Record<MaintenanceCategory, string> = {
  PLUMBING: "Plumbing",
  ELECTRICAL: "Electrical",
  HEATING_COOLING: "Heating and cooling",
  APPLIANCE: "Appliance",
  DOORS_WINDOWS_LOCKS: "Doors, windows and locks",
  STRUCTURAL: "Structural",
  PEST_CONTROL: "Pest control",
  GENERAL: "General",
};

export const HAZARD_LABELS: Record<SafetyHazard, string> = {
  GAS_LEAK: "Gas leak",
  CARBON_MONOXIDE: "Carbon monoxide",
  FIRE: "Fire",
  ELECTRICAL: "Electrical danger",
  FLOODING: "Flooding",
  SEWAGE: "Sewage",
  STRUCTURAL: "Structural damage",
};

export const CONFIDENCE_LABELS: Record<TriageConfidence, string> = {
  HIGH: "High",
  MEDIUM: "Medium",
  LOW: "Low",
};

/** Why a person has to assess a request. */
export const REVIEW_REASON_LABELS: Record<ReviewReason, string> = {
  AI_NOT_CONFIGURED: "AI is not set up",
  AI_UNAVAILABLE: "The AI service was not available",
  AI_REFUSED: "The AI declined to assess it",
  AI_INVALID_OUTPUT: "The AI gave an answer that could not be used",
  LOW_CONFIDENCE: "The AI is not sure",
};

export const YES_NO_LABELS: Record<string, string> = {
  YES: "Yes",
  NO: "No",
  NOT_SURE: "Not sure",
};

/** The API can know values that this app does not know yet. */
export const labelOf = (
  labels: Record<string, string>,
  value: string,
): string =>
  (Object.hasOwn(labels, value) ? labels[value] : undefined) ??
  `Other (${value})`;

const ACTIVITY_LABELS: Record<ActivityType, string> = {
  SUBMITTED: "Request submitted",
  PHOTO_SKIPPED: "A photo was left out",
  SAFETY_CHECKED: "Safety check found a danger",
  TRIAGE_STARTED: "Assessment started",
  TRIAGE_COMPLETED: "Assessment completed",
  TRIAGE_FAILED: "Assessment failed",
  ANSWERED: "Questions answered",
  MANAGER_REVIEWED: "Reviewed by a manager",
  EMERGENCY_EMAIL_SENT: "Email about the emergency sent",
  EMERGENCY_EMAIL_FAILED: "Email about the emergency not sent",
};

/** Why an email was not sent, and whether the backend tries again. */
export const EMAIL_FAILURE_LABELS: Record<string, string> = {
  NOT_CONFIGURED:
    "Email is not set up. It is tried again every hour for a day, while this is an emergency.",
  NO_ADDRESS:
    "The manager's account has no email address. It is tried again every hour for a day, while this is an emergency.",
  UNAVAILABLE:
    "The mail server was not available. It is tried again while this is an emergency.",
  REJECTED:
    "The mail server refused the email. It is tried again while this is an emergency.",
  LIMIT_REACHED:
    "10 emails about this tenant and home went out within 24 hours, so none was sent for this emergency.",
  GAVE_UP: "It could not be sent for a day, so it is not tried again.",
};

/** The backend's safety rules. It can know more of them than the web app does. */
const RULE_LABELS: Record<string, string> = {
  GAS_SMELL: "The text mentions a smell of gas",
  GAS_ESCAPE: "The text mentions escaping gas or a gas alarm",
  CO_PRESENT: "The text mentions carbon monoxide or exhaust fumes",
  CO_ALARM: "The text mentions a carbon monoxide alarm",
  CO_SYMPTOMS: "The text mentions symptoms of carbon monoxide",
  FIRE_OR_SMOKE: "The text mentions fire or smoke",
  BURNT_SMELL: "The text mentions a burnt smell",
  SMOKE_ALARM_ACTIVE: "The text mentions a smoke alarm going off",
  SPARKS: "The text mentions sparks",
  ELECTRIC_SHOCK: "The text mentions an electric shock",
  EXPOSED_WIRES: "The text mentions exposed wires",
  OUTLET_OVERHEATING: "The text mentions overheating electrics",
  ELECTRICAL_BANG: "The text mentions a bang or flash from the electrics",
  WATER_NEAR_ELECTRICS: "The text mentions water near electrics",
  MAJOR_FLOODING: "The text mentions serious flooding",
  BURST_PIPE: "The text mentions a burst pipe",
  WATER_GUSHING: "The text mentions gushing water",
  SEWAGE: "The text mentions sewage",
  COLLAPSE: "The text mentions a collapse or serious damage to the building",
  ANSWER_SMELL_OF_GAS: "The tenant did not rule out a smell of gas",
  ANSWER_SMOKE_OR_BURNING: "The tenant did not rule out smoke or burning",
  ANSWER_SPARKS_OR_SHOCK:
    "The tenant did not rule out sparks or an electric shock",
  ANSWER_WATER_NEAR_ELECTRICS:
    "The tenant did not rule out water near electrics",
  ...Object.fromEntries(
    Object.entries(HAZARD_LABELS).map(([hazard, label]) => [
      `REPORTED_${hazard}`,
      `The tenant ticked: ${label}`,
    ]),
  ),
};

export const ruleLabel = (id: string) =>
  Object.hasOwn(RULE_LABELS, id)
    ? RULE_LABELS[id]
    : `Other safety rule (${id})`;

export const activityLabel = (type: string) =>
  Object.hasOwn(ACTIVITY_LABELS, type)
    ? ACTIVITY_LABELS[type as ActivityType]
    : `Other activity (${type})`;
