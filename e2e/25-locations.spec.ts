import { expect, test, type Locator, type Page } from "@playwright/test";
import { createProfile } from "./helpers";

// Journey 25: the Locations page. A place is made, one is put inside it, renamed, moved and deleted through the dialogs, a
// spool typed into a place shows up in it, and at phone width nothing scrolls sideways. The journey uses its own names.

const ROOM = "Journey Room";
// 60 characters without a space: the longest name there is, and the hardest one to fit on a phone
const LONG = "J".repeat(60);

const dialog = (page: Page) => page.getByRole("dialog");
const status = (page: Page) => page.getByRole("status");
const tree = (page: Page) => page.getByRole("region", { name: "Place tree" });

/** Opens the page and the top-level dialog, whichever button the tree offers (empty or not). */
async function newRoot(page: Page, name: string) {
  await page.goto("/locations");
  await page.getByRole("button", { name: /^\+ (First place|New top-level place)$/ }).click();
  await dialog(page).locator('input[name="name"]').fill(name);
  await dialog(page).getByRole("button", { name: "Create" }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(status(page)).toHaveText(`Created: ${name}`);
}

/** How many lines the text of an element takes: its text boxes, those at about the same height counted once. */
const linesOf = (cell: Locator) =>
  cell.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const middles = [...range.getClientRects()].filter((r) => r.width > 0).map((r) => r.top + r.height / 2);
    middles.sort((a, b) => a - b);
    return middles.filter((m, i) => i === 0 || m - middles[i - 1] > 8).length;
  });

test.describe.serial("storage places", () => {
  test("a place and a place inside it are made through the dialogs", async ({ page }) => {
    await newRoot(page, ROOM);
    await page.getByRole("button", { name: "+ New place here" }).click();
    await dialog(page).locator('input[name="name"]').fill("Bin");
    await dialog(page).getByRole("button", { name: "Create" }).click();
    await expect(status(page)).toHaveText(`Created: ${ROOM} / Bin`);
    await expect(page.getByRole("heading", { level: 2, name: "Bin" })).toBeVisible();
    await expect(tree(page).getByRole("link", { name: /^Bin/ })).toHaveAttribute("aria-current", "page");
  });

  test("a taken name is named before saving, then rename and move work", async ({ page }) => {
    await page.goto("/locations");
    await tree(page).getByRole("link", { name: /^Bin/ }).click();
    await page.getByRole("button", { name: "Rename" }).click();
    await dialog(page).locator('input[name="name"]').fill("Tray");
    await dialog(page).getByRole("button", { name: "Save" }).click();
    await expect(status(page)).toHaveText(`Saved: ${ROOM} / Tray`);
    // a second rename in a row: the dialog opens fresh and closes again
    await page.getByRole("button", { name: "Rename" }).click();
    await dialog(page).locator('input[name="name"]').fill("Bin");
    await dialog(page).getByRole("button", { name: "Save" }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(status(page)).toHaveText(`Saved: ${ROOM} / Bin`);

    await page.getByRole("button", { name: "Move" }).click();
    await dialog(page).getByRole("radio", { name: "Top level" }).check();
    await dialog(page).getByRole("button", { name: "Move" }).click();
    await expect(status(page)).toHaveText("Moved: Bin. Spools affected: 0.");

    await page.getByRole("button", { name: "+ New place here" }).click();
    await dialog(page).locator('input[name="name"]').fill("Twin");
    await dialog(page).getByRole("button", { name: "Create" }).click();
    await expect(status(page)).toHaveText("Created: Bin / Twin");
    await page.getByRole("button", { name: "+ New top-level place" }).click();
    await dialog(page).locator('input[name="name"]').fill(ROOM.toLowerCase());
    await expect(dialog(page).getByRole("alert")).toHaveText("There is already a place with this name here.");
    await expect(dialog(page).getByRole("button", { name: "Create" })).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
  });

  test("a place with a place in it is not deleted; an empty one is, and its parent gets selected", async ({ page }) => {
    await page.goto("/locations");
    await tree(page).getByRole("link", { name: /^Bin/ }).click();
    await page.getByRole("button", { name: "Delete" }).click();
    await expect(dialog(page).getByRole("button", { name: "Delete" })).toBeDisabled();
    await dialog(page).getByRole("button", { name: "Cancel" }).click();

    await tree(page).getByRole("link", { name: /^Twin/ }).click();
    await page.getByRole("button", { name: "Delete" }).click();
    await dialog(page).getByRole("button", { name: "Delete" }).click();
    await expect(status(page)).toHaveText("Deleted: Bin / Twin");
    await expect(page.getByRole("heading", { level: 2, name: "Bin" })).toBeVisible();
    await expect(tree(page).getByRole("link", { name: /^Twin/ })).toHaveCount(0);
  });

  test("a spool typed into the place shows up there, and a phone does not scroll sideways", async ({ page }) => {
    // 500 g: not the usual weight, so the remaining cell reads "500 g ... / 500 g", the longest form
    await createProfile(page, { manufacturer: "Acme Testfil", product: "Journey Places PLA", netWeight: "500" });
    await page.getByText("Add spool without a purchase").click();
    const add = page.locator("form").filter({ has: page.getByRole("button", { name: "Add spool" }) });
    // with a tree the location is the place picker
    await add.getByRole("button", { name: /^Location / }).click();
    await add.getByRole("option", { name: new RegExp(`^${ROOM}`) }).click();
    await add.getByRole("button", { name: "Add spool" }).click();
    await expect(page.getByText("Spool added")).toBeVisible();

    await newRoot(page, LONG);
    await page.setViewportSize({ width: 390, height: 800 });
    const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(await sideways()).toBe(0);
    await tree(page)
      .getByRole("link", { name: new RegExp(`^${ROOM}`) })
      .click();
    await expect(page.getByRole("cell", { name: "directly here" })).toBeVisible();
    expect(await sideways()).toBe(0);
    // the code and what is left stay on one line: the table scrolls in its own box instead
    const cells = page.locator("table.tbl tbody tr").first().locator("td");
    // the first cell is the tick box: the code is the second cell, the remaining the fifth
    await expect(cells.nth(4)).toContainText("/ 500 g");
    for (const column of [1, 4]) expect(await linesOf(cells.nth(column))).toBe(1);
    // the dialogs lie over the page, so their own width is what counts; open them on the place with the longest name
    await tree(page)
      .getByRole("link", { name: new RegExp(`^${LONG}`) })
      .click();
    await expect(page.getByRole("heading", { level: 2, name: LONG })).toBeVisible();
    for (const name of ["+ New place here", "Rename", "Move", "Delete"]) {
      await page.getByRole("button", { name }).click();
      const box = (await dialog(page).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(390);
      expect(await dialog(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
      // the keyboard starts inside and stays inside; in the move list with a target chosen that is not the first one
      const inside = () => dialog(page).evaluate((el) => el.contains(document.activeElement));
      expect(await inside()).toBe(true);
      if (name === "Move") await dialog(page).locator('input[type="radio"]:not(:disabled)').last().check();
      for (const key of [...Array(6).fill("Tab"), ...Array(6).fill("Shift+Tab")]) {
        await page.keyboard.press(key);
        expect(await inside(), `${name}: ${key}`).toBe(true);
      }
      await page.keyboard.press("Escape");
      await expect(dialog(page)).toHaveCount(0);
    }
    expect(await sideways()).toBe(0);
  });
});
