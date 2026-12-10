import { expect, test, type Page } from "@playwright/test";
import { createProfile, field } from "./helpers";

// Journey 8: the two form pages load clean. The profile form is rendered on the server and hydrated in the browser; if the two
// disagree (the country names once did: the server's and the browser's ICU name a few countries differently) React throws away
// the server markup and logs a hydration error on every load. This journey opens New filament and Edit in both languages and
// fails on any console error or uncaught page error. It is a complement to the unit cell that pins the cause (the form takes the
// country labels from a prop): whether THIS machine's browser and Node disagree depends on their ICU data, so the journey can
// show the fault only where they do.

const LANGS = [
  { lang: "en", country: "Hungary" },
  { lang: "hu", country: "Magyarország" },
] as const;

/** Collects the console errors and the uncaught page errors of the page from now on. */
function watchErrors(page: Page): string[] {
  const seen: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") seen.push(`console.error: ${m.text()}`);
  });
  page.on("pageerror", (e) => seen.push(`pageerror: ${e.message}`));
  return seen;
}

test.describe.serial("the form pages load without console errors", () => {
  let id: number;

  test("set-up: a profile to edit", async ({ page }) => {
    id = await createProfile(page, { manufacturer: "Acme Console", product: "Clean Load PLA" });
  });

  for (const { lang, country } of LANGS) {
    test(`New filament and Edit are clean in ${lang}`, async ({ page, context }) => {
      await context.addCookies([{ name: "fc_lang", value: lang, domain: "127.0.0.1", path: "/" }]);
      const errors = watchErrors(page);

      for (const path of ["/filaments/new", `/filaments/${id}/edit`]) {
        await page.goto(path);
        await page.waitForLoadState("networkidle");
        // hydrated and interactive: the country select carries the whole list in the page language
        const select = field(page, "countryOfOrigin");
        await expect(select.locator("option", { hasText: country })).toHaveCount(1);
        await select.selectOption("HU");
        await expect(select).toHaveValue("HU");
      }

      expect(errors).toEqual([]);
    });
  }
});
