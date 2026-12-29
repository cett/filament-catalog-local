import { expect, test } from "@playwright/test";
import { createProfile } from "./helpers";

// The history of a spool on its card: a place change and an event in one list, newest day first, the move before the event of the
// same day, and the filter (All, Moves, Events) that chooses which rows show. The move is made in the spool's edit form, into a place of
// the tree chosen in the place picker (once there are places, the form has the picker, not a text field), the event is a measurement
// recorded in the event form. The event controls stay on the event.

test.describe.serial("the place history of a spool", () => {
  test("the card lists the move and the event in one list, and the filter chooses the rows", async ({ page }) => {
    const profileId = await createProfile(page, { manufacturer: "Acme History", product: "History PLA", netWeight: "1000" });

    // the place the spool is moved into: a top-level place of the tree
    await page.goto("/locations");
    await page.getByRole("button", { name: /^\+ (First place|New top-level place)$/ }).click();
    await page.getByRole("dialog").locator('input[name="name"]').fill("History Shelf");
    await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
    await expect(page.getByRole("status")).toHaveText("Created: History Shelf");

    // a spool with no purchase, so there is no price to read
    await page.goto(`/filaments/${profileId}`);
    await page.getByText("Add spool without a purchase").click();
    const add = page.locator("form").filter({ has: page.getByRole("button", { name: "Add spool" }) });
    await add.getByLabel("Purchased weight (g)").fill("1000");
    await add.getByRole("button", { name: "Add spool" }).click();
    await expect(page).toHaveURL(new RegExp(`/filaments/${profileId}\\?ok=`));

    const card = page.locator('li[id^="keszlet-"]').first();
    await expect(card).toBeVisible();

    // the first change: the spool gets a place (the move; nothing was there before), picked in the place picker
    await card.getByText("Edit spool data").click();
    const edit = card.locator("form").filter({ has: page.getByRole("button", { name: "Save spool" }) });
    await edit
      .getByRole("button", { name: /^Location/ })
      .first()
      .click();
    await edit.getByRole("option", { name: /History Shelf/ }).click();
    await edit.getByRole("button", { name: "Save spool" }).click();
    await expect(page).toHaveURL(new RegExp(`/filaments/${profileId}\\?ok=`));

    // the second row: a measurement of today, so it is on the same day as the move
    const card2 = page.locator('li[id^="keszlet-"]').first();
    await card2.getByText(/Record event/).click();
    const event = card2.locator("form").filter({ has: page.getByRole("button", { name: "Record", exact: true }) });
    await event.getByLabel("Measured remaining (g)").fill("800");
    await event.getByRole("button", { name: "Record", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("Event recorded");

    const card3 = page.locator('li[id^="keszlet-"]').first();
    // the event log is a closed details after the save: open it again, so the rows and their buttons are visible
    const log = card3.locator("details").first();
    if (!(await log.evaluate((d) => (d as HTMLDetailsElement).open))) await card3.getByText(/Record event/).click();
    const rows = card3.locator("ol > li");
    // the move of today is above the measurement of today; the move reads from no place to the shelf, by the interface
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText("no place → History Shelf");
    await expect(rows.nth(0)).toContainText("Interface");
    await expect(rows.nth(1)).toContainText("800 g");
    // the event keeps its own controls: the move has none
    await expect(rows.nth(1).getByRole("button", { name: "Edit", exact: true })).toBeVisible();
    await expect(rows.nth(0).getByRole("button")).toHaveCount(0);

    const show = card3.getByRole("group", { name: "Show" });
    await show.getByRole("button", { name: "Moves", exact: true }).click();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("no place → History Shelf");
    await expect(show.getByRole("button", { name: "Moves", exact: true })).toHaveAttribute("aria-pressed", "true");

    await show.getByRole("button", { name: "Events", exact: true }).click();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("800 g");

    await show.getByRole("button", { name: "All", exact: true }).click();
    await expect(rows).toHaveCount(2);
  });
});
