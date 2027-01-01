import type { SafetyHazard } from "@prisma/client";

import { guidanceFor } from "./guidance";

/** Nothing here comes from the tenant or from text of the AI, and nothing may be added that does. */
export interface Emergency {
  requestId: string;
  hazards: SafetyHazard[];
  propertyName: string;
  propertyAddress: string;
  homeLabel: string;
  raisedAt: Date;
  /** The next emergencies of this tenant and home send no email for now. */
  isLastForNow: boolean;
}

/** Managers write the names. In a subject, a line break would start a new header. */
const oneLine = (name: string): string =>
  name.replace(/[\s\p{Cc}]+/gu, " ").trim();

const ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (character) => ENTITIES[character] ?? character);

/** In UTC, because no property has a time zone. */
const formatTime = (time: Date): string =>
  `${time.toISOString().slice(0, 16).replace("T", " ")} UTC`;

export function emergencyEmail(
  emergency: Emergency,
  webUrl: string,
): { subject: string; text: string; html: string } {
  const { requestId, hazards, raisedAt, isLastForNow } = emergency;
  const property = oneLine(emergency.propertyName);
  const home = oneLine(emergency.homeLabel);
  const dangers =
    hazards.length > 0
      ? guidanceFor(hazards)
          .map(({ title }) => title)
          .join(", ")
      : undefined;

  const intro = "A maintenance request became an emergency.";
  const facts = [
    `Danger: ${dangers ?? "not named"}`,
    `Property: ${property}, ${oneLine(emergency.propertyAddress)}`,
    `Home: ${home}`,
    `Time: ${formatTime(raisedAt)}`,
  ];
  const link = `${webUrl}/manage/${requestId}`;
  const ending = [
    "You have to sign in to see the details.",
    ...(isLastForNow
      ? [
          "Further emergencies from this tenant and home are only in the app for now, for up to 24 hours.",
        ]
      : []),
  ];

  return {
    subject: `Emergency: ${dangers ?? "danger not named"}, ${property}, ${home}`,
    text: `${intro}\n\n${facts.join("\n")}\n\nOpen the request: ${link}\n${ending.join("\n\n")}`,
    html: [
      `<p>${intro}</p>`,
      `<p>${facts.map(escapeHtml).join("<br>\n")}</p>`,
      `<p><a href="${escapeHtml(link)}">Open the request</a></p>`,
      ...ending.map((sentence) => `<p>${sentence}</p>`),
    ].join("\n"),
  };
}
