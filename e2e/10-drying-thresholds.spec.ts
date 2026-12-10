import { expect, test } from "@playwright/test";
import { createProfile } from "./helpers";

// Journey 10: the drying thresholds. On the Equipment page the medium threshold is set to 14 days and saved; a PETG filament
// page then states the moisture sensitivity with the new days, and the reset puts the default (7 days) back. The journey makes
// its own profile and restores the defaults at the end, so the other journeys see the defaults.

const PRODUCT = "Journey Thresholds PETG";
const LINE = (days: number) => `Moisture sensitivity: Medium (drying advised after ${days} days)`;

let profileId = 0;

/** The drying thresholds card: the form that holds the medium field. */
const thresholdsForm = (page: import("@playwright/test").Page) => page.locator("form").filter({ has: page.locator("#eq-drying-medium") });

test.describe.serial("drying thresholds", () => {
  test("a PETG filament shows the default moisture line (7 days)", async ({ page }) => {
    profileId = await createProfile(page, { manufacturer: "Acme Testfil", product: PRODUCT, family: "PETG" });
    await page.goto(`/filaments/${profileId}`);
    await expect(page.getByText(LINE(7))).toBeVisible();
  });

  test("the medium threshold saved on the Equipment page reaches the filament page", async ({ page }) => {
    await page.goto("/equipment");
    const form = thresholdsForm(page);
    await expect(form.getByRole("heading")).toHaveText("Drying thresholds");
    await form.locator("#eq-drying-medium").fill("14");
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await expect(form.getByRole("status")).toHaveText("Saved.");

    await page.goto(`/filaments/${profileId}`);
    await expect(page.getByText(LINE(14))).toBeVisible();
  });

  test("an invalid value is refused on the Equipment page and the line keeps 14 days", async ({ page }) => {
    await page.goto("/equipment");
    const form = thresholdsForm(page);
    await form.locator("#eq-drying-medium").fill("400");
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await expect(form.getByText(/Medium: enter a whole number of days from 1 to 365/)).toBeVisible();
    await expect(form.locator("#eq-drying-medium")).toHaveValue("400");

    await page.goto(`/filaments/${profileId}`);
    await expect(page.getByText(LINE(14))).toBeVisible();
  });

  test("reset to defaults puts the 7 days back", async ({ page }) => {
    await page.goto("/equipment");
    const form = thresholdsForm(page);
    await form.getByRole("button", { name: "Reset to defaults" }).click();
    await expect(form.locator("#eq-drying-medium")).toHaveValue("");

    await page.goto(`/filaments/${profileId}`);
    await expect(page.getByText(LINE(7))).toBeVisible();
  });

  test("a value typed but never saved is cleared by the reset as well", async ({ page }) => {
    await page.goto("/equipment");
    const form = thresholdsForm(page);
    await form.locator("#eq-drying-low").fill("45");
    await form.getByRole("button", { name: "Reset to defaults" }).click();
    await expect(form.locator("#eq-drying-low")).toHaveValue("");
  });
});
