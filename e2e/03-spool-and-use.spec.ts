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
    await form.getByLabel("Used (g)").fill("lots");
    await form.getByRole("button", { name: "Log it" }).click();

    await expect(page.getByRole("alert").filter({ hasText: "Used (g): enter a number" })).toBeVisible();
    await expect(page.locator("#keszlet li").first()).toContainText("850");
  });

  test("using more than what is left empties the estimate to zero, never below", async ({ page }) => {
    await page.goto(`/filaments/${profileId}`);
    await page.getByLabel(/Log filament used/).click();
    const form = usedForm(page);
    await form.getByLabel("Used (g)").fill("2000");
    await form.getByRole("button", { name: "Log it" }).click();

    const spool = page.locator("#keszlet li").first();
    // the remaining weight and the event log both say zero; no estimate is ever shown with a minus sign
    await expect(spool).toContainText("≈ 0 g");
    await expect(spool).toContainText("→ ≈ 0 g (estimate)");
    await expect(spool).not.toContainText(/≈\s*-/);
  });
});
