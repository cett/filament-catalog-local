import { expect, test, type Page } from "@playwright/test";
import { createProfile } from "./helpers";

// Journey 11: the settings page. The language switcher lives here now (not in the top bar); the system currency is locked once a
// purchase exists (journey 04 makes one); the low-stock limit is saved, and an invalid one is refused with the typed text kept.
// The journey puts the limit back to its default at the end, and the settings page loads without console errors in both languages.

const lowStockForm = (page: Page) => page.locator("form").filter({ has: page.locator("#settings-low-stock") });
const currencyForm = (page: Page) => page.locator("form").filter({ has: page.locator("#settings-system-currency") });

/** Collects the console errors and the uncaught page errors of the page from now on. */
function watchErrors(page: Page): string[] {
  const seen: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") seen.push(`console.error: ${m.text()}`);
  });
  page.on("pageerror", (e) => seen.push(`pageerror: ${e.message}`));
  return seen;
}

test.describe.serial("settings", () => {
  test("the settings page is in the menu, and the language switcher moved there from the top bar", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("group", { name: "Language" })).toHaveCount(0);
    await page.getByRole("link", { name: "Settings", exact: true }).first().click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
    await expect(page.getByRole("group", { name: "Language" })).toBeVisible();
  });

  // journey 06 removed the demo data, and with it the purchases of journey 04: no purchase is left here, so the field is open
  test("the system currency can be changed while there is no purchase, and goes back to HUF", async ({ page }) => {
    await page.goto("/settings");
    const form = currencyForm(page);
    await expect(form.locator("#settings-system-currency")).toBeEnabled();
    await form.locator("#settings-system-currency").selectOption("EUR");
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await expect(form.getByRole("status")).toHaveText("Saved.");

    await page.goto("/settings");
    await expect(currencyForm(page).locator("#settings-system-currency")).toHaveValue("EUR");
    await currencyForm(page).locator("#settings-system-currency").selectOption("HUF");
    await currencyForm(page).getByRole("button", { name: "Save", exact: true }).click();
    await expect(currencyForm(page).getByRole("status")).toHaveText("Saved.");
  });

  test("a low-stock limit is saved, and an invalid one is refused with the typed text kept", async ({ page }) => {
    await page.goto("/settings");
    await lowStockForm(page).locator("#settings-low-stock").fill("350");
    await lowStockForm(page).getByRole("button", { name: "Save", exact: true }).click();
    await expect(lowStockForm(page).getByRole("status")).toHaveText("Saved.");

    await page.goto("/settings");
    await expect(lowStockForm(page).locator("#settings-low-stock")).toHaveValue("350");

    await lowStockForm(page).locator("#settings-low-stock").fill("0");
    await lowStockForm(page).getByRole("button", { name: "Save", exact: true }).click();
    await expect(lowStockForm(page).getByText("The low-stock limit is a whole number of grams from 1 to 100000.")).toBeVisible();
    await expect(lowStockForm(page).locator("#settings-low-stock")).toHaveValue("0");
  });

  test("the default limit is put back", async ({ page }) => {
    await page.goto("/settings");
    await lowStockForm(page).locator("#settings-low-stock").fill("200");
    await lowStockForm(page).getByRole("button", { name: "Save", exact: true }).click();
    await expect(lowStockForm(page).getByRole("status")).toHaveText("Saved.");
  });

  // the advanced block is closed until opened; a value out of range is refused with its message and the typed text kept, and the
  // "Default" button puts the default back into the box (nothing is stored until Save)
  test("the advanced block starts closed; an out-of-range value is refused, and the default button puts the default back", async ({
    page,
  }) => {
    await page.goto("/settings");
    const section = page.locator("section").filter({ has: page.locator("#settings-advanced-cache_ttl_hours") });
    await expect(section.locator("details")).not.toHaveAttribute("open", "");
    await section.getByText("Show advanced settings").click();
    await section.locator("#settings-advanced-cache_ttl_hours").fill("500");
    await section.getByRole("button", { name: "Save", exact: true }).click();
    await expect(section.getByText("The catalogue cache lifetime is a whole number of hours, from 1 to 168.")).toBeVisible();
    await expect(section.locator("#settings-advanced-cache_ttl_hours")).toHaveValue("500");
    await section.getByRole("button", { name: "Default", exact: true }).first().click();
    await expect(section.locator("#settings-advanced-cache_ttl_hours")).toHaveValue("24");
    await section.getByRole("button", { name: "Save", exact: true }).click();
    await expect(section.getByRole("status")).toHaveText("Saved.");
  });

  // the top of the upload range (11 MB) is accepted: the request body limit of the proxy must be above it, or the upload is cut off
  // and answered with a server error. The limit is put back to its default at the end.
  test("an upload of exactly 11 MB is accepted at the top of the upload limit", async ({ page }) => {
    await page.goto("/settings");
    const section = page.locator("section").filter({ has: page.locator("#settings-advanced-upload_max_mib") });
    await section.getByText("Show advanced settings").click();
    await section.locator("#settings-advanced-upload_max_mib").fill("11");
    await section.getByRole("button", { name: "Save", exact: true }).click();
    await expect(section.getByRole("status")).toHaveText("Saved.");

    const id = await createProfile(page, { manufacturer: "Acme Limit", product: "Upload Limit PLA" });
    await page.goto(`/filaments/${id}#dokumentumok`);
    const pdf = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(11 * 1024 * 1024 - 9)]);
    await page.locator("#dokumentumok input[type=file]").setInputFiles({ name: "big.pdf", mimeType: "application/pdf", buffer: pdf });
    await page.locator("#dokumentumok").getByRole("button", { name: "Upload", exact: true }).click();
    await expect(page.getByText("Uploaded", { exact: true })).toBeVisible();

    await page.goto("/settings");
    const back = page.locator("section").filter({ has: page.locator("#settings-advanced-upload_max_mib") });
    await back.getByText("Show advanced settings").click();
    await back.getByRole("button", { name: "Default", exact: true }).last().click();
    await back.getByRole("button", { name: "Save", exact: true }).click();
    await expect(back.getByRole("status")).toHaveText("Saved.");
  });

  for (const { lang, language } of [
    { lang: "en", language: "Language" },
    { lang: "hu", language: "Nyelv" },
  ] as const) {
    test(`the settings page loads clean in ${lang}`, async ({ page, context }) => {
      await context.addCookies([{ name: "fc_lang", value: lang, domain: "127.0.0.1", path: "/" }]);
      const errors = watchErrors(page);
      await page.goto("/settings");
      await page.waitForLoadState("networkidle");
      await expect(page.getByRole("group", { name: language })).toBeVisible();
      expect(errors).toEqual([]);
    });
  }
});
