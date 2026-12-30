import type { SafetyHazard } from "@prisma/client";

export interface SafetyGuidance {
  title: string;
  steps: string[];
}

/** Most urgent first: this is the order tenants read them in. */
const BY_URGENCY: SafetyHazard[] = [
  "GAS_LEAK",
  "CARBON_MONOXIDE",
  "FIRE",
  "ELECTRICAL",
  "STRUCTURAL",
  "FLOODING",
  "SEWAGE",
];

const GUIDANCE: Record<SafetyHazard, SafetyGuidance> = {
  GAS_LEAK: {
    title: "Possible gas leak",
    steps: [
      "Leave the building now and take everyone with you.",
      "Do not use switches, flames or phones inside.",
      "From outside, call your gas utility's emergency line or your local emergency number.",
    ],
  },
  CARBON_MONOXIDE: {
    title: "Possible carbon monoxide",
    steps: [
      "Get everyone outside into fresh air now.",
      "Call your local emergency number, and say if anyone feels unwell.",
      "Do not go back in until the emergency service says it is safe.",
    ],
  },
  FIRE: {
    title: "Possible fire",
    steps: [
      "Leave the building now.",
      "Call your local emergency number from outside.",
      "Do not go back in.",
    ],
  },
  ELECTRICAL: {
    title: "Electrical danger",
    steps: [
      "Keep everyone away from the area, and do not touch it or any water near it.",
      "If there is smoke, fire or an injury, leave and call your local emergency number.",
      "Otherwise call your electricity utility's emergency line.",
    ],
  },
  STRUCTURAL: {
    title: "Possible structural damage",
    steps: [
      "Leave the affected area now and keep others out.",
      "If anyone is hurt or the building feels unsafe, leave it and call your local emergency number.",
    ],
  },
  FLOODING: {
    title: "Serious water problem",
    steps: [
      "Stay out of the water and away from outlets and appliances.",
      "If you are in danger, leave and call your local emergency number.",
    ],
  },
  SEWAGE: {
    title: "Sewage in the home",
    steps: [
      "Keep people and pets away from the affected area.",
      "Do not touch the water.",
      "If anyone feels unwell, contact a medical service.",
    ],
  },
};

/** For an emergency with no known hazard. */
const GENERAL: SafetyGuidance = {
  title: "This may be an emergency",
  steps: [
    "If anyone is in danger, leave the area now.",
    "Call your local emergency number.",
  ],
};

export function guidanceFor(hazards: SafetyHazard[]): SafetyGuidance[] {
  if (hazards.length === 0) return [GENERAL];

  return BY_URGENCY.filter((hazard) => hazards.includes(hazard)).map(
    (hazard) => GUIDANCE[hazard],
  );
}
