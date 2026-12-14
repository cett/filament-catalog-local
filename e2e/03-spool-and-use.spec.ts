import { expect, test, type Page } from "@playwright/test";
import { createProfile } from "./helpers";

// Journey 3: a spool and its use. A spool is added to a profile, a usage event is logged, and the profile page shows the
// remaining weight (an estimate, marked as one) and the new status. The journey makes its own profile.

let profileId = 0;

/** The "I used some" form of the first spool on the page. */
const usedForm = (page: Page) => page.locator("details").filter({ has: page.getByLabel(/Log filament used/) });

test.describe.serial("spool and use", () => {
  test("a spool added without a purchase shows up sealed, with its full weight", async ({ page }) => {
    profileId = await createProfile(page, { manufacturer: "Acme Testfil", product: "Journey Spool PETG", family: "PETG" });

    await page.getByText("Add spool without a purchase").click();
    const add = page.locator("form").filter({ has: page.getByRole("button", { name: "Add spool" }) });
    await add.getByLabel("Purchased weight (g)").fill("1000");
    await add.getByRole("button", { name: "Add spool" }).click();

    await expect(page).toHaveURL(new RegExp(`/filaments/${profileId}\\?ok=`));
    await expect(page.getByRole("heading", { level: 2, name: /Stock/ })).toContainText("1 active");
    const spool = page.locator("#keszlet li").first();
    // the status badge, not the text of the spool: the status names also appear as the options of its edit form
    await expect(spool.locator(".badge").first()).toHaveText("Sealed");
    await expect(spool).toContainText("1 kg");
  });

  test("logging 150 g used leaves an estimated 850 g and opens the spool", async ({ page }) => {
    await page.goto(`/filaments/${profileId}`);
    await page.getByLabel(/Log filament used/).click();
    const form = usedForm(page);
    await form.getByLabel("Name (the item)").fill("Test print");
    await form.getByLabel("Used (g)").fill("150");
    await form.getByRole("button", { name: "Log it" }).click();

    await expect(page.getByRole("status")).toContainText("Event recorded");
    const spool = page.locator("#keszlet li").first();
    await expect(spool.locator(".badge").first()).toHaveText("Open");
    await expect(spool).toContainText("≈");
    await expect(spool).toContainText("850");
  });

  test("an amount that is not a number is refused with a message and the weight stays", async ({ page }) => {
    await page.goto(`/filaments/${profileId}`);
    await page.getByLabel(/Log filament used/).click();
    const form = usedForm(page);
    await form.getByLabel("Name (the item)").fill("Test print");
    await form.getByLabel("Used (g)").fill("lots");
    await form.getByRole("button", { name: "Log it" }).click();

    await expect(page.getByRole("alert").filter({ hasText: "Used (g): enter a number" })).toBeVisible();
    await expect(page.locator("#keszlet li").first()).toContainText("850");
  });

  test("using more than what is left empties the estimate to zero, never below", async ({ page }) => {
    await page.goto(`/filaments/${profileId}`);
    await page.getByLabel(/Log filament used/).click();
    const form = usedForm(page);
    await form.getByLabel("Name (the item)").fill("Test print");
    await form.getByLabel("Used (g)").fill("2000");
    await form.getByRole("button", { name: "Log it" }).click();

    const spool = page.locator("#keszlet li").first();
    // the remaining weight and the event log both say zero; no estimate is ever shown with a minus sign
    await expect(spool).toContainText("≈ 0 g");
    await expect(spool).toContainText("→ ≈ 0 g (estimate)");
    await expect(spool).not.toContainText(/≈\s*-/);
  });

  // ---- editing, deleting and back-dating an event: the summary comes first, only the approval saves ----

  /** The log of the first spool, opened. */
  const openLog = async (page: Page) => {
    const spool = page.locator("#keszlet li").first();
    await spool.getByText(/Record event/).click();
    return spool;
  };
  const summary = (page: Page) => page.getByTestId("spool-event-review");

  test("editing an event shows a summary first and saves only on approval", async ({ page }) => {
    await page.goto(`/filaments/${profileId}`);
    const spool = await openLog(page);
    // the log lists the newest event first: the 2000 g print, then the 150 g one (the last Edit button)
    await spool.getByRole("button", { name: "Edit", exact: true }).last().click();
    const form = spool.locator("form").filter({ has: page.getByRole("button", { name: "Continue to the summary" }) });
    await expect(form.getByLabel("Used (g)")).toHaveValue("150");
    await form.getByLabel("Used (g)").fill("250");
    await form.getByRole("button", { name: "Continue to the summary" }).click();

    await expect(summary(page)).toBeVisible();
    await expect(summary(page).getByTestId("spool-event-review-event")).toContainText("150 g");
    await expect(summary(page).getByTestId("spool-event-review-event")).toContainText("250 g");
    // nothing is saved yet: the stored log still says 850 after the first print
    await page.reload();
    await expect(page.locator("#keszlet li").first()).toContainText("→ ≈ 850 g");

    // do it again and approve
    const again = await openLog(page);
    await again.getByRole("button", { name: "Edit", exact: true }).last().click();
    const f2 = again.locator("form").filter({ has: page.getByRole("button", { name: "Continue to the summary" }) });
    await f2.getByLabel("Used (g)").fill("250");
    await f2.getByRole("button", { name: "Continue to the summary" }).click();
    await summary(page).getByRole("button", { name: "Approve and save" }).click();

    await expect(page.getByRole("status")).toContainText("Event change saved");
    await expect(page.locator("#keszlet li").first()).toContainText("→ ≈ 750 g");
  });

  test("Cancel in the summary leaves the event as it is", async ({ page }) => {
    await page.goto(`/filaments/${profileId}`);
    const spool = await openLog(page);
    await spool.getByRole("button", { name: "Edit", exact: true }).last().click();
    const form = spool.locator("form").filter({ has: page.getByRole("button", { name: "Continue to the summary" }) });
    await form.getByLabel("Used (g)").fill("999");
    await form.getByRole("button", { name: "Continue to the summary" }).click();
    await expect(summary(page)).toBeVisible();
    await summary(page).getByRole("button", { name: "Cancel" }).click();
    await expect(summary(page)).toHaveCount(0);
    await expect(spool).toContainText("→ ≈ 750 g");
  });

  test("an event dated before a stored one goes to a summary page, and only its approval records it", async ({ page }) => {
    await page.goto(`/filaments/${profileId}`);
    const spool = await openLog(page);
    const add = spool.locator("form").filter({ has: page.getByRole("button", { name: "Record", exact: true }) });
    await add.getByLabel("Date").fill("2020-01-01");
    await add.getByLabel("Measured remaining (g)").fill("900");
    await add.getByRole("button", { name: "Record", exact: true }).click();

    await expect(page).toHaveURL(new RegExp(`/filaments/${profileId}/event-review`));
    await expect(summary(page)).toBeVisible();
    await expect(summary(page).getByTestId("spool-event-review-later")).toBeVisible();
    // opening the page recorded nothing
    await page.goto(`/filaments/${profileId}`);
    await expect(page.locator("#keszlet li").first()).toContainText("log (2)");

    const again = await openLog(page);
    const form = again.locator("form").filter({ has: page.getByRole("button", { name: "Record", exact: true }) });
    await form.getByLabel("Date").fill("2020-01-01");
    await form.getByLabel("Measured remaining (g)").fill("900");
    await form.getByRole("button", { name: "Record", exact: true }).click();
    await summary(page).getByRole("button", { name: "Approve and record" }).click();

    await expect(page).toHaveURL(new RegExp(`/filaments/${profileId}\\?ok=`));
    const spool2 = page.locator("#keszlet li").first();
    await expect(spool2).toContainText("log (3)");
    // the measurement is the first event now: 900 g, then the 250 g print leaves 650 g
    await expect(spool2).toContainText("650");
  });

  test("deleting an event goes through the summary and recalculates the spool", async ({ page }) => {
    await page.goto(`/filaments/${profileId}`);
    const spool = await openLog(page);
    // the first line of the log is the newest event, the 2000 g print
    await spool.locator("ol li").first().getByRole("button", { name: "Delete" }).click();
    await expect(summary(page)).toBeVisible();
    await summary(page).getByRole("button", { name: "Approve and delete" }).click();

    await expect(page.getByRole("status")).toContainText("Event change saved");
    const after = page.locator("#keszlet li").first();
    await expect(after).toContainText("log (2)");
    await expect(after).toContainText("650");
    await expect(after).not.toContainText("≈ 0 g");
  });

  test("a recorded drying shows as the last drying of the spool, with its temperature and time", async ({ page }) => {
    await page.goto(`/filaments/${profileId}`);
    const spool = await openLog(page);
    // the date stays at its default (today): an earlier date would be a back-dated event and go to the summary page
    const add = spool.locator("form").filter({ has: page.getByRole("button", { name: "Record", exact: true }) });
    await add.getByLabel("Type").selectOption("dry");
    await add.getByLabel("Drying temperature").fill("55");
    await add.getByLabel("Drying time").fill("4");
    await add.getByRole("button", { name: "Record", exact: true }).click();

    await expect(page.getByRole("status")).toContainText("Event recorded");
    const after = page.locator("#keszlet li").first();
    await expect(after).toContainText("Last drying");
    await expect(after).toContainText("55 °C · 4 h");
  });
});
