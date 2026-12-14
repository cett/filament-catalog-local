import { expect, test } from "@playwright/test";

// Journey 04b: the system currency is locked while purchases exist. It runs right after journey 04, which made the purchases, and
// before journey 06 removes the demo data (and with it those purchases). The journeys share one database and run in file order.

test("the system currency is locked on the settings page once a purchase exists", async ({ page }) => {
  await page.goto("/settings");
  const form = page.locator("form").filter({ has: page.locator("#settings-system-currency") });
  await expect(form.locator("#settings-system-currency")).toBeDisabled();
  await expect(form.getByText("There are purchases, so the currency cannot change now.")).toBeVisible();
});
