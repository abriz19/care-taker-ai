import { SafetyHazard } from "@prisma/client";

import { guidanceFor } from "./guidance";
import { QUESTIONS } from "./questions";

const titles = (hazards: SafetyHazard[]): string[] =>
  guidanceFor(hazards).map(({ title }) => title);

describe("guidanceFor", () => {
  it.each<[SafetyHazard, string, string[]]>([
    [
      "GAS_LEAK",
      "Possible gas leak",
      [
        "Leave the building now and take everyone with you.",
        "Do not use switches, flames or phones inside.",
        "From outside, call your gas utility's emergency line or your local emergency number.",
      ],
    ],
    [
      "CARBON_MONOXIDE",
      "Possible carbon monoxide",
      [
        "Get everyone outside into fresh air now.",
        "Call your local emergency number, and say if anyone feels unwell.",
        "Do not go back in until the emergency service says it is safe.",
      ],
    ],
    [
      "FIRE",
      "Possible fire",
      [
        "Leave the building now.",
        "Call your local emergency number from outside.",
        "Do not go back in.",
      ],
    ],
    [
      "ELECTRICAL",
      "Electrical danger",
      [
        "Keep everyone away from the area, and do not touch it or any water near it.",
        "If there is smoke, fire or an injury, leave and call your local emergency number.",
        "Otherwise call your electricity utility's emergency line.",
      ],
    ],
    [
      "FLOODING",
      "Serious water problem",
      [
        "Stay out of the water and away from outlets and appliances.",
        "If you are in danger, leave and call your local emergency number.",
      ],
    ],
    [
      "SEWAGE",
      "Sewage in the home",
      [
        "Keep people and pets away from the affected area.",
        "Do not touch the water.",
        "If anyone feels unwell, contact a medical service.",
      ],
    ],
    [
      "STRUCTURAL",
      "Possible structural damage",
      [
        "Leave the affected area now and keep others out.",
        "If anyone is hurt or the building feels unsafe, leave it and call your local emergency number.",
      ],
    ],
  ])("gives the fixed text for %s", (hazard, title, steps) => {
    expect(guidanceFor([hazard])).toEqual([{ title, steps }]);
  });

  it("gives general guidance when no hazard is known", () => {
    expect(guidanceFor([])).toEqual([
      {
        title: "This may be an emergency",
        steps: [
          "If anyone is in danger, leave the area now.",
          "Call your local emergency number.",
        ],
      },
    ]);
  });

  it("lists every hazard once, the most urgent first", () => {
    const all = Object.values(SafetyHazard);

    expect(titles([...all].reverse().concat(all))).toEqual([
      "Possible gas leak",
      "Possible carbon monoxide",
      "Possible fire",
      "Electrical danger",
      "Possible structural damage",
      "Serious water problem",
      "Sewage in the home",
    ]);
  });

  it("never asks for a repair", () => {
    const texts = [
      ...guidanceFor([]),
      ...guidanceFor(Object.values(SafetyHazard)),
    ]
      .flatMap(({ steps }) => steps)
      .concat(Object.values(QUESTIONS).map(({ text }) => text));

    for (const text of texts) {
      expect(text).not.toMatch(
        /\b(repair|fix|open|test|reset|unplug|replace|tighten|turn (off|on)|shut off|switch (off|on))\b/i,
      );
    }
  });
});
