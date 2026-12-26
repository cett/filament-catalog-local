import { expect, test, type Page } from "@playwright/test";
import { createProfile } from "./helpers";

// Journey 12: the print list. The journey makes its own profile and spool, logs two prints (one of them failed),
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
    await form.getByRole("checkbox", { name: "Failed print" }).check();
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
    await expect(failed.getByRole("img", { name: "Failed" })).toHaveCount(1);
    await expect(failed.getByRole("img", { name: "Failed" })).toHaveClass(/text-danger/);
    await expect(rows.filter({ hasText: "Tartókonzol" }).getByRole("img", { name: "Successful" })).toHaveCount(1);
    await expect(rows.filter({ hasText: "Tartókonzol" }).getByRole("img", { name: "Successful" })).toHaveClass(/text-ok/);
    await expect(page.getByText(/\d+ prints · [\d.,]+ g used · \d+ failed/)).toBeVisible();
    // the merge column's header ticks every print of the page; the grams column is headed with the unit's meaning
    await expect(page.getByRole("columnheader").getByRole("checkbox", { name: "all on this page" })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Keep", exact: true })).toHaveCount(0);
    await expect(page.getByRole("columnheader", { name: "Filament used", exact: true })).toBeVisible();
    // the spools column carries the codes, each linked to its spool in the stock section of its profile
    await expect(rows.filter({ hasText: "Tartókonzol" }).locator('a[href*="#keszlet-"]')).not.toHaveCount(0);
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

  test("the list filters by material and maker, and a date range with no print shows no row", async ({ page }) => {
    await page.goto("/prints?material=PLA&maker=Acme%20Testfil");
    const rows = page.locator("table tbody tr");
    await expect(rows.filter({ hasText: "Tartókonzol" })).toHaveCount(1);
    await expect(rows.filter({ hasText: "Próbakocka" })).toHaveCount(1);

    await page.goto("/prints?material=PLA&from=2099-01-01");
    await expect(page.locator("table tbody tr")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Clear filters" })).toBeVisible();
  });

  test("the merge bar: one tick disables Merge, two open the dialog with a row per tick, Escape closes it", async ({ page }) => {
    await page.goto("/prints");
    const rows = page.locator("table tbody tr");
    const open = page.getByRole("button", { name: "Merge...", exact: true });
    await rows.filter({ hasText: "Tartókonzol" }).getByRole("checkbox").check();
    await expect(open).toBeDisabled();
    await rows.filter({ hasText: "Próbakocka" }).getByRole("checkbox").check();
    await expect(open).toBeEnabled();
    await open.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("radio")).toHaveCount(2);
    await expect(dialog.getByText("Total grams")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(open).toBeFocused();
    await expect(rows.filter({ hasText: "Próbakocka" }).getByRole("checkbox")).toBeChecked();
  });

  test("two prints are merged from the list: the ticked ones move into the picked one", async ({ page }) => {
    await page.goto("/prints");
    const rows = page.locator("table tbody tr");
    const before = await rows.count();
    await rows.filter({ hasText: "Tartókonzol" }).getByRole("checkbox").check();
    await rows.filter({ hasText: "Próbakocka" }).getByRole("checkbox").check();
    await page.getByRole("button", { name: "Merge...", exact: true }).click();
    await page.getByRole("dialog").getByRole("radio", { name: "Tartókonzol" }).check();
    await page.getByRole("dialog").getByRole("button", { name: "Merge", exact: true }).click();

    await expect(page.getByRole("status")).toContainText("Prints merged");
    await expect(rows).toHaveCount(before - 1);
    await expect(rows.filter({ hasText: "Próbakocka" })).toHaveCount(0);
    await expect(rows.filter({ hasText: "Tartókonzol" })).toHaveCount(1);
  });

  test("a print is edited on its own page: the name and the failed flag are saved and listed", async ({ page }) => {
    await page.goto("/prints");
    await page.locator("table tbody tr").filter({ hasText: "Tartókonzol" }).getByRole("link", { name: "Tartókonzol" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Edit print" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 }).getByRole("img", { name: "Successful" })).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1 }).getByRole("img", { name: "Successful" })).toHaveClass(/text-ok/);

    await page.getByLabel("Name").fill("Tartókonzol 2");
    await page.getByRole("checkbox", { name: "Failed print" }).check();
    await page.getByRole("button", { name: "Save" }).click();

    await expect(page.getByRole("status")).toContainText("Saved.");
    await expect(page.getByLabel("Name")).toHaveValue("Tartókonzol 2");
    await page.getByRole("link", { name: "Back to the list" }).click();
    const row = page.locator("table tbody tr").filter({ hasText: "Tartókonzol 2" });
    await expect(row).toHaveCount(1);
    await expect(row.locator(".badge")).toHaveText("failed");
    await expect(row.getByRole("img", { name: "Failed" })).toHaveCount(1);
    await expect(row.getByRole("img", { name: "Failed" })).toHaveClass(/text-danger/);
  });

  test("a print on two spools is entered at once: both lines are logged; a refused line logs neither", async ({ page }) => {
    // a second spool on the journey's profile, so the entry has two spools to pick from
    await page.goto(`/filaments/${profileId}`);
    await page.getByText("Add spool without a purchase").click();
    const add = page.locator("form").filter({ has: page.getByRole("button", { name: "Add spool" }) });
    await add.getByLabel("Purchased weight (g)").fill("1000");
    await add.getByRole("button", { name: "Add spool" }).click();
    await expect(page).toHaveURL(new RegExp(`/filaments/${profileId}\\?ok=`));

    // the spool choices name their profile: the two spools of the journey's profile are the options with its name
    await page.goto("/prints/new");
    const choices = page.locator("fieldset select").first().locator("option", { hasText: "Journey Print PLA" });
    const [first, second] = [await choices.nth(0).getAttribute("value"), await choices.nth(1).getAttribute("value")];
    await page.getByLabel("Name (the item)").fill("Kétteres");
    await page
      .locator("fieldset select")
      .nth(0)
      .selectOption(first ?? "");
    await page.locator("fieldset input").nth(0).fill("10");
    await page.getByRole("button", { name: "+ line" }).click();
    await page
      .locator("fieldset select")
      .nth(1)
      .selectOption(second ?? "");
    await page.locator("fieldset input").nth(1).fill("20");
    await page.getByRole("button", { name: "Save the print" }).click();
    await expect(page.getByRole("status")).toContainText("The print is logged on its spools");

    await page.goto("/prints");
    const rows = page.locator("table tbody tr");
    await expect(rows.filter({ hasText: "Kétteres" })).toHaveCount(1);
    await expect(rows.filter({ hasText: "Kétteres" })).toContainText("30");

    // a date earlier than the spools' later events: refused, so the print is not listed
    await page.goto("/prints/new");
    await page.getByLabel("Name (the item)").fill("Visszadatált");
    await page.getByLabel("Date").fill("2000-01-01");
    await page
      .locator("fieldset select")
      .nth(0)
      .selectOption(first ?? "");
    await page.locator("fieldset input").nth(0).fill("5");
    await page.getByRole("button", { name: "Save the print" }).click();
    // the route announcer is also role=alert (it takes the page title after a client navigation): match the refusal by its text
    await expect(page.getByRole("alert").filter({ hasText: "A line is dated before a later event on its spool" })).toBeVisible();
    await page.goto("/prints");
    await expect(rows.filter({ hasText: "Visszadatált" })).toHaveCount(0);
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
