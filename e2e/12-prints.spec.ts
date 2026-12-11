import { expect, test, type Page } from "@playwright/test";
import { createProfile } from "./helpers";

// Journey 12: the print list (issue #40). The journey makes its own profile and spool, logs two prints (one of them failed),
// then checks the list: the rows, the totals, the search that ignores accents, the failed filter, the menu link and the g+n shortcut.

let profileId = 0;

/** The "I used some" form of the first spool on the page. */
const usedForm = (page: Page) => page.locator("details").filter({ has: page.getByLabel(/Log filament used/) });

test.describe.serial("prints", () => {
  test("two prints are logged on a spool, each with its name", async ({ page }) => {
    profileId = await createProfile(page, { manufacturer: "Acme Testfil", product: "Journey Print PLA", family: "PLA" });

    await page.getByText("Add spool without a purchase").click();
    const add = page.locator("form").filter({ has: page.getByRole("button", { name: "Add spool" }) });
    await add.getByLabel("Purchased weight (g)").fill("1000");
    await add.getByRole("button", { name: "Add spool" }).click();
    await expect(page).toHaveURL(new RegExp(`/filaments/${profileId}\\?ok=`));

    await page.goto(`/filaments/${profileId}`);
    await page.getByLabel(/Log filament used/).click();
    let form = usedForm(page);
    await form.getByLabel("Name (the item)").fill("Tartókonzol");
    await form.getByLabel("Used (g)").fill("150");
    await form.getByRole("button", { name: "Log it" }).click();
    await expect(page.getByRole("status")).toContainText("Event recorded");

    await page.goto(`/filaments/${profileId}`);
    await page.getByLabel(/Log filament used/).click();
    form = usedForm(page);
    await form.getByLabel("Name (the item)").fill("Próbakocka");
    await form.getByLabel("Used (g)").fill("60");
    await form.getByLabel("Failed print").check();
    await form.getByRole("button", { name: "Log it" }).click();
    await expect(page.getByRole("status")).toContainText("Event recorded");
  });

  test("the print list shows both prints, the failed one marked, and the totals of the list", async ({ page }) => {
    // the database is shared with the earlier journeys, whose prints are listed too: this journey checks its own rows
    await page.goto("/prints");
    await expect(page.getByRole("heading", { level: 1, name: "Prints" })).toBeVisible();
    const rows = page.locator("table tbody tr");
    await expect(rows.filter({ hasText: "Tartókonzol" })).toHaveCount(1);
    const failed = rows.filter({ hasText: "Próbakocka" });
    await expect(failed).toHaveCount(1);
    await expect(failed.locator(".badge")).toHaveText("failed");
    await expect(page.getByText(/\d+ prints · [\d.,]+ g deducted · \d+ failed/)).toBeVisible();
  });

  test("the search ignores accents, and the failed filter keeps the failed print only", async ({ page }) => {
    await page.goto("/prints");
    await page.getByLabel("Search by print name").fill("tartokonzol");
    await page.getByRole("button", { name: "Filter" }).click();
    await expect(page.locator("table tbody tr")).toHaveCount(1);
    await expect(page.locator("table tbody tr")).toContainText("Tartókonzol");

    await page.goto("/prints?failed=1");
    await expect(page.locator("table tbody tr")).toHaveCount(1);
    await expect(page.locator("table tbody tr")).toContainText("Próbakocka");
  });

  test("the menu links the print list, and g then n opens it from any page", async ({ page }) => {
    await page.goto("/catalog");
    await expect(page.locator('aside a[href="/prints"]').first()).toBeVisible();

    await page.locator("body").click({ position: { x: 1, y: 1 } });
    await page.keyboard.press("g");
    await page.keyboard.press("n");
    await expect(page).toHaveURL(/\/prints$/);
  });
});
