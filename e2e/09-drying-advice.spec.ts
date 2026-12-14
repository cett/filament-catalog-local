import { expect, test, type Page } from "@playwright/test";
import { createProfile } from "./helpers";

// Journey 9: the drying advice. A PLA spool (threshold 30 days) that was dried 60 days ago and is in use is advised for drying:
// the spool row shows the badge, the use form shows one muted note, and both are on the catalogue table too. Recording a drying
// today clears the advice. The advice never blocks the use: the form still posts. The journey makes its own profile.

const PRODUCT = "Journey Drying PLA";

let profileId = 0;

/** The local calendar date, N days before today, as the form's date field takes it (YYYY-MM-DD). */
function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  const pad = (x: number) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The "I used some" form of the first spool on the page. */
const usedForm = (page: Page) => page.locator("details").filter({ has: page.getByLabel(/Log filament used/) });

/** The log of the first spool, opened. */
const openLog = async (page: Page) => {
  const spool = page.locator("#keszlet li").first();
  await spool.getByText(/Record event/).click();
  return spool;
};
const summary = (page: Page) => page.getByTestId("spool-event-review");

test.describe.serial("drying advice", () => {
  test("a sealed spool is never advised, even with no drying recorded", async ({ page }) => {
    profileId = await createProfile(page, { manufacturer: "Acme Testfil", product: PRODUCT, family: "PLA" });

    await page.getByText("Add spool without a purchase").click();
    const add = page.locator("form").filter({ has: page.getByRole("button", { name: "Add spool" }) });
    await add.getByLabel("Purchased weight (g)").fill("1000");
    await add.getByRole("button", { name: "Add spool" }).click();

    await expect(page).toHaveURL(new RegExp(`/filaments/${profileId}\\?ok=`));
    const spool = page.locator("#keszlet li").first();
    await expect(spool.locator(".badge").first()).toHaveText("Sealed");
    await expect(spool).not.toContainText("Drying advised");
  });

  test("a drying dated 60 days back is recorded at once: no event is stored after it", async ({ page }) => {
    await page.goto(`/filaments/${profileId}`);
    const spool = await openLog(page);
    const add = spool.locator("form").filter({ has: page.getByRole("button", { name: "Record", exact: true }) });
    await add.getByLabel("Date").fill(daysAgo(60));
    await add.getByLabel("Type").selectOption("dry");
    await add.getByLabel("Drying temperature").fill("55");
    await add.getByLabel("Drying time").fill("4");
    await add.getByRole("button", { name: "Record", exact: true }).click();

    // the summary is only for an event dated before a stored one; this spool has none, so the drying is written as it is
    await expect(page.getByRole("status")).toContainText("Event recorded");
    await expect(summary(page)).toHaveCount(0);
    await expect(page.locator("#keszlet li").first()).toContainText("55 °C · 4 h");
  });

  test("using the spool shows the drying advice on its row and in the use form", async ({ page }) => {
    await page.goto(`/filaments/${profileId}`);
    await page.getByLabel(/Log filament used/).click();
    const form = usedForm(page);
    await form.getByLabel("Name (the item)").fill("Test print");
    await form.getByLabel("Used (g)").fill("100");
    await form.getByRole("button", { name: "Log it" }).click();

    await expect(page.getByRole("status")).toContainText("Event recorded");
    const spool = page.locator("#keszlet li").first();
    await expect(spool.locator(".badge").first()).toHaveText("Open");
    // 60 days since the drying, threshold 30 days for PLA: advised
    await expect(spool.locator(".badge-warn")).toHaveText("Drying advised (60 days)");

    // the use form keeps the note above its button and still posts
    await page.goto(`/filaments/${profileId}`);
    await page.getByLabel(/Log filament used/).click();
    await expect(usedForm(page)).toContainText("drying is advised");
    await expect(usedForm(page).getByRole("button", { name: "Log it" })).toBeEnabled();
  });

  test("the catalogue table shows the same advice on the spool row", async ({ page }) => {
    // the spools view lists the spools, the table view the profiles only
    await page.goto(`/catalog?view=spools&q=${encodeURIComponent(PRODUCT)}`);
    const row = page.locator("tr", { hasText: PRODUCT });
    await expect(row.locator(".badge-warn")).toHaveText("Drying advised (60 days)");
  });

  test("a drying recorded today clears the advice from the row and the form", async ({ page }) => {
    await page.goto(`/filaments/${profileId}`);
    const spool = await openLog(page);
    // the date stays at its default (today): no summary, the event is recorded at once
    const add = spool.locator("form").filter({ has: page.getByRole("button", { name: "Record", exact: true }) });
    await add.getByLabel("Type").selectOption("dry");
    await add.getByLabel("Drying temperature").fill("55");
    await add.getByLabel("Drying time").fill("4");
    await add.getByRole("button", { name: "Record", exact: true }).click();

    await expect(page.getByRole("status")).toContainText("Event recorded");
    const after = page.locator("#keszlet li").first();
    await expect(after).toContainText("Last drying");
    await expect(after.locator(".badge-warn")).toHaveCount(0);

    await page.goto(`/filaments/${profileId}`);
    await page.getByLabel(/Log filament used/).click();
    await expect(usedForm(page)).not.toContainText("drying is advised");
  });
});
