import { expect, test, type Page } from "@playwright/test";
import { createProfile } from "./helpers";

// Journey 31: vacuum bags at phone width. Two spools of a profile of its own are ticked in the catalogue's spool table, put into
// a new bag, and the bag is opened again: the ticks, the dialogs and the messages are read on a 375 px screen, and nothing scrolls
// sideways. The journey uses its own names.

// the names are made again by each attempt of the first test (a retry would otherwise find its own leftovers, and the shelf name
// would already exist): the rows the second test counts are only the ones of its own product
let SHELF = "Bag Shelf";
let PRODUCT = "Journey Bag PLA";

const dialog = (page: Page) => page.getByRole("dialog");
const bar = (page: Page) => page.getByRole("region", { name: "Selected spools" });
// a spool row's tick box; "Select all spools on this page" is not one of them (its word after "Select" is lower case)
const rows = (page: Page) => page.getByRole("checkbox", { name: /^Select [A-Z]/ });
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe.serial("bags at phone width", () => {
  test.use({ viewport: { width: 375, height: 800 } });

  test("two spools of a new profile are put on a shelf", async ({ page }) => {
    const run = Date.now();
    SHELF = `Bag Shelf ${run}`;
    PRODUCT = `Journey Bag PLA ${run}`;
    await page.goto("/locations");
    await page.getByRole("button", { name: /^\+ (First place|New top-level place)$/ }).click();
    await dialog(page).locator('input[name="name"]').fill(SHELF);
    await dialog(page).locator('select[name="kind"]').selectOption("shelf");
    await dialog(page).getByRole("button", { name: "Create" }).click();
    await expect(page.getByRole("status")).toHaveText(`Created: ${SHELF}`);

    await createProfile(page, { manufacturer: "Acme Testfil", product: PRODUCT, netWeight: "1000" });
    for (let i = 0; i < 2; i++) {
      await page.getByText("Add spool without a purchase").click();
      const add = page.locator("form").filter({ has: page.getByRole("button", { name: "Add spool" }) });
      await add.getByRole("button", { name: /^Location/ }).click();
      await add.getByRole("combobox", { name: "Search the places" }).fill(SHELF);
      await add.getByRole("combobox", { name: "Search the places" }).press("Enter");
      await add.getByRole("button", { name: "Add spool" }).click();
      await expect(page.getByText("Spool added")).toBeVisible();
    }
  });

  test("ticked spools go into a new bag, and the bag is opened again, on a phone", async ({ page }) => {
    await page.goto(`/catalog?view=spools&q=${encodeURIComponent(PRODUCT)}`);
    await expect(rows(page)).toHaveCount(2);
    expect(await sideways(page)).toBe(0);

    await rows(page).nth(0).check();
    await rows(page).nth(1).check();
    await expect(bar(page)).toContainText("Selected: 2");
    await bar(page).getByRole("button", { name: "Into a bag" }).click();
    await expect(dialog(page)).toContainText("Into a bag (2 spools)");
    expect(await sideways(page)).toBe(0);
    // a new bag with no name gets the next free one, and goes where the spools are
    await dialog(page).getByRole("button", { name: "Into the bag" }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByText("2 spools went into a bag.")).toBeVisible();
    expect(await sideways(page)).toBe(0);

    // the two spools are in the bag now: ticking them offers to open it
    await rows(page).nth(0).check();
    await rows(page).nth(1).check();
    await bar(page).getByRole("button", { name: "Open bags" }).click();
    await expect(dialog(page)).toContainText("Goes to: ");
    expect(await sideways(page)).toBe(0);
    await dialog(page).getByRole("button", { name: "Open", exact: true }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByText(/bags opened\./)).toBeVisible();
    expect(await sideways(page)).toBe(0);
  });
});
