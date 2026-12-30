import { expect, test, type Page } from "@playwright/test";
import { createProfile } from "./helpers";

// Journey 36: from ticked spools to the label sheet, at phone width. Three spools of a profile of its own stand on a shelf, two
// are ticked, first in the catalogue's spool table and then in the list of the shelf, and the "Labels" link of the selection bar
// opens the label page with those two and no other. The A4 sheet is read back from the PDF. The journey uses its own names.

// made again by each attempt, so that a retry does not find the leftovers of the one before it
let SHELF = "Sheet Shelf";
let PRODUCT = "Journey Sheet PLA";

const dialog = (page: Page) => page.getByRole("dialog");
const bar = (page: Page) => page.getByRole("region", { name: "Selected spools" });
// a spool row's tick box; "Select all spools on this page" is not one of them (its word after "Select" is lower case)
const rows = (page: Page) => page.getByRole("checkbox", { name: /^Select [A-Z]/ });
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
/** the spool codes of the first `n` ticked boxes, read from their names */
const codesOf = async (page: Page, n: number) => {
  const codes: string[] = [];
  for (let i = 0; i < n; i++) codes.push((await rows(page).nth(i).getAttribute("aria-label"))!.replace("Select ", ""));
  return codes;
};

/** Opens the labels from the selection bar and reads the sheet: the two ticked spools on one A4 page, the third one nowhere. */
async function sheetOf(page: Page, ticked: string[], other: string) {
  await bar(page).getByRole("link", { name: "Labels", exact: true }).click();
  await expect(page).toHaveURL(/\/locations\/labels\?spool=FC-\d+&spool=FC-\d+$/);
  await expect(page.getByRole("heading", { name: "Labels" })).toBeVisible();
  await page.getByRole("button", { name: "A4 sheet" }).click();
  await expect(page.getByRole("button", { name: "Print (2)" })).toBeVisible();
  expect(await sideways(page)).toBe(0);

  await page.emulateMedia({ media: "print" });
  const sheet = page.locator(".label-print > .label-out");
  await expect(sheet).toHaveCount(1);
  await expect(sheet.getByRole("img", { name: /^QR code: / })).toHaveCount(2);
  for (const code of ticked) await expect(sheet).toContainText(code);
  await expect(sheet).not.toContainText(other);
  // no emulated media: the PDF is made with the print rules
  await page.emulateMedia({ media: null });
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString("latin1");
  expect(pdf.match(/\/Type\s*\/Page\b/g)?.length).toBe(1);
}

test.describe.serial("labels of ticked spools at phone width", () => {
  test.use({ viewport: { width: 375, height: 800 } });

  test("three spools of a new profile are put on a shelf", async ({ page }) => {
    const run = Date.now();
    SHELF = `Sheet Shelf ${run}`;
    PRODUCT = `Journey Sheet PLA ${run}`;
    await page.goto("/locations");
    await page.getByRole("button", { name: /^\+ (First place|New top-level place)$/ }).click();
    await dialog(page).locator('input[name="name"]').fill(SHELF);
    await dialog(page).locator('select[name="kind"]').selectOption("shelf");
    await dialog(page).getByRole("button", { name: "Create" }).click();
    await expect(page.getByRole("status")).toHaveText(`Created: ${SHELF}`);

    await createProfile(page, { manufacturer: "Acme Testfil", product: PRODUCT, netWeight: "1000" });
    for (let i = 0; i < 3; i++) {
      await page.getByText("Add spool without a purchase").click();
      const add = page.locator("form").filter({ has: page.getByRole("button", { name: "Add spool" }) });
      await add.getByRole("button", { name: /^Location/ }).click();
      await add.getByRole("combobox", { name: "Search the places" }).fill(SHELF);
      await add.getByRole("combobox", { name: "Search the places" }).press("Enter");
      await add.getByRole("button", { name: "Add spool" }).click();
      // one more spool on the page: the answer of this save is in. "Spool added" would still show from the save before.
      await expect(page.getByRole("link", { name: "Label", exact: true })).toHaveCount(i + 1);
    }
  });

  test("two spools ticked in the catalogue reach the sheet", async ({ page }) => {
    await page.goto(`/catalog?view=spools&q=${encodeURIComponent(PRODUCT)}`);
    await expect(rows(page)).toHaveCount(3);
    const [first, second, third] = await codesOf(page, 3);
    await rows(page).nth(0).check();
    await rows(page).nth(1).check();
    await expect(bar(page)).toContainText("Selected: 2");
    expect(await sideways(page)).toBe(0);
    await sheetOf(page, [first!, second!], third!);
  });

  test("two spools ticked in the list of the shelf reach the sheet", async ({ page }) => {
    await page.goto("/locations");
    await page.getByRole("link", { name: SHELF }).first().click();
    await expect(rows(page)).toHaveCount(3);
    const [first, second, third] = await codesOf(page, 3);
    await rows(page).nth(1).check();
    await rows(page).nth(2).check();
    await expect(bar(page)).toContainText("Selected: 2");
    expect(await sideways(page)).toBe(0);
    await sheetOf(page, [second!, third!], first!);
  });
});
