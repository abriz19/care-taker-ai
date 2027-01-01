import { SafetyHazard } from "@prisma/client";

import { emergencyEmail, type Emergency } from "./emergency-email";

const emergency: Emergency = {
  requestId: "0b7e6f0c-3d0f-4a55-9f0e-2a1f3c4d5e6f",
  hazards: ["GAS_LEAK"],
  propertyName: "Riverside",
  propertyAddress: "1 River Street",
  homeLabel: "Unit 4",
  raisedAt: new Date("2030-01-01T09:05:59.000Z"),
  isLastForNow: false,
};
const WEB_URL = "https://app.example.test";
const emailFor = (change: Partial<Emergency> = {}) =>
  emergencyEmail({ ...emergency, ...change }, WEB_URL);

describe("emergencyEmail", () => {
  it("names the danger, the home, the time and the link", () => {
    expect(emailFor()).toEqual({
      subject: "Emergency: Possible gas leak, Riverside, Unit 4",
      text: `A maintenance request became an emergency.

Danger: Possible gas leak
Property: Riverside, 1 River Street
Home: Unit 4
Time: 2030-01-01 09:05 UTC

Open the request: https://app.example.test/manage/0b7e6f0c-3d0f-4a55-9f0e-2a1f3c4d5e6f
You have to sign in to see the details.`,
      html: `<p>A maintenance request became an emergency.</p>
<p>Danger: Possible gas leak<br>
Property: Riverside, 1 River Street<br>
Home: Unit 4<br>
Time: 2030-01-01 09:05 UTC</p>
<p><a href="https://app.example.test/manage/0b7e6f0c-3d0f-4a55-9f0e-2a1f3c4d5e6f">Open the request</a></p>
<p>You have to sign in to see the details.</p>`,
    });
  });

  it("ends with a fixed sentence when no more emails follow for now", () => {
    const plain = emailFor();
    const { subject, text, html } = emailFor({ isLastForNow: true });
    const sentence =
      "Further emergencies from this tenant and home are only in the app for now, for up to 24 hours.";

    expect(subject).toBe(plain.subject);
    expect(text).toBe(`${plain.text}\n\n${sentence}`);
    expect(html).toBe(`${plain.html}\n<p>${sentence}</p>`);
  });

  it("lists every danger once, the most urgent first", () => {
    const all = Object.values(SafetyHazard);
    const dangers =
      "Possible gas leak, Possible carbon monoxide, Possible fire, Electrical danger, Possible structural damage, Serious water problem, Sewage in the home";

    const { subject, text, html } = emailFor({
      hazards: [...all].reverse().concat(all),
    });

    expect(subject).toBe(`Emergency: ${dangers}, Riverside, Unit 4`);
    expect(text).toContain(`Danger: ${dangers}\n`);
    expect(html).toContain(`Danger: ${dangers}<br>`);
  });

  it("says so when no danger is known", () => {
    const { subject, text } = emailFor({ hazards: [] });

    expect(subject).toBe("Emergency: danger not named, Riverside, Unit 4");
    expect(text).toContain("Danger: not named\n");
  });

  it.each(["\n", "\r\n", "\r", "\t", "\u2028", "\u0000", "\u0085"])(
    "keeps names on one line: %j",
    (separator) => {
      const { subject, text, html } = emailFor({
        propertyName: ` River${separator}Bcc: zz@example.test `,
        propertyAddress: `1${separator}Street`,
        homeLabel: `Unit${separator}4`,
      });

      expect(subject).toBe(
        "Emergency: Possible gas leak, River Bcc: zz@example.test, Unit 4",
      );
      for (const body of [text, html]) {
        expect(body).toContain(
          "Property: River Bcc: zz@example.test, 1 Street",
        );
        expect(body).toContain("Home: Unit 4");
      }
    },
  );

  it("escapes names in the HTML only", () => {
    const { subject, text, html } = emailFor({
      propertyName: `<a href="https://zz.test">A & 'B'</a>`,
      homeLabel: "<img src=x>",
    });

    expect(html).toContain(
      "Property: &lt;a href=&quot;https://zz.test&quot;&gt;A &amp; &#39;B&#39;&lt;/a&gt;, 1 River Street<br>",
    );
    expect(html).toContain("Home: &lt;img src=x&gt;<br>");
    expect(subject).toContain("<img src=x>");
    expect(text).toContain("Home: <img src=x>\n");
  });
});
