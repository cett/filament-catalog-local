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
      // one more spool on the page: the answer of this save is in. "Spool added" would still show from the save before.
      await expect(page.getByRole("link", { name: "Label", exact: true })).toHaveCount(i + 1);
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

  test("on a phone, the Slots form takes a spool out of its bag and puts it back by the default choice, and by an empty bag", async ({
    page,
  }) => {
    // the two spools of the first test go into a new bag on the shelf, then a printer gets two external holders for them
    const printer = `Bag Printer ${Date.now()}`;
    await page.goto(`/catalog?view=spools&q=${encodeURIComponent(PRODUCT)}`);
    await expect(rows(page)).toHaveCount(2);
    await rows(page).nth(0).check();
    await rows(page).nth(1).check();
    await bar(page).getByRole("button", { name: "Into a bag" }).click();
    await dialog(page).getByRole("button", { name: "Into the bag" }).click();
    await expect(page.getByText("2 spools went into a bag.")).toBeVisible();

    await page.goto("/locations");
    await page.getByRole("button", { name: /^\+ (First place|New top-level place)$/ }).click();
    await dialog(page).locator('input[name="name"]').fill(printer);
    await dialog(page).locator('select[name="kind"]').selectOption("printer");
    await dialog(page).getByRole("button", { name: "Create" }).click();
    await expect(page.getByRole("status")).toHaveText(`Created: ${printer}`);

    await page.goto("/locations?tab=slots");
    const region = page.getByRole("region", { name: `External holders: ${printer}` });
    const card = (name: string) => region.getByRole("article", { name });
    const codeOf = async (name: string) => (await card(name).getByRole("link").first().textContent())!;
    for (const name of ["External holder 1", "External holder 2"]) {
      await region.getByRole("button", { name: /a slot directly under the printer/ }).click();
      await expect(card(name)).toBeVisible();
    }
    expect(await sideways(page)).toBe(0);

    // a spool from the bag goes into each holder: the bag is empty then
    const load = async (name: string) => {
      await card(name).getByRole("button", { name: "Load", exact: true }).click();
      await dialog(page).getByRole("textbox").fill(PRODUCT);
      await dialog(page).getByRole("radio").first().check();
      await dialog(page).getByRole("button", { name: "Load", exact: true }).click();
      await expect(dialog(page)).toHaveCount(0);
    };
    await load("External holder 1");
    const code1 = await codeOf("External holder 1");
    await load("External holder 2");
    const code2 = await codeOf("External holder 2");
    expect(await sideways(page)).toBe(0);

    // the first one goes back into an empty bag: the one it came from is empty while it is in the slot
    await card("External holder 1").getByRole("button", { name: "Unload", exact: true }).click();
    await dialog(page)
      .getByRole("radio", { name: /^Into an empty bag/ })
      .check();
    expect(await sideways(page)).toBe(0);
    await dialog(page).getByRole("button", { name: "Unload", exact: true }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByRole("status")).toContainText(`${code1} unloaded, now at: ${SHELF} / `);

    // the default choice is the bag it came from, and it goes through (the place list is locked by the bag choice)
    await card("External holder 2").getByRole("button", { name: "Unload", exact: true }).click();
    await expect(dialog(page).getByRole("radio", { name: /^Into the same bag/ })).toBeChecked();
    expect(await sideways(page)).toBe(0);
    await dialog(page).getByRole("button", { name: "Unload", exact: true }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByRole("status")).toContainText(`${code2} unloaded, now at: ${SHELF} / `);

    // a swap: the spool that is loaded goes back into its bag, the other one of the bag goes into the holder
    await load("External holder 1");
    const out = await codeOf("External holder 1");
    await card("External holder 1").getByRole("button", { name: "Swap" }).click();
    await expect(dialog(page)).toContainText("Leaves the slot");
    // the swap dialog has a weighing field too: the search is the one with the placeholder
    await dialog(page).getByPlaceholder("Search by code, name, material or place").fill(PRODUCT);
    await dialog(page).getByRole("radio").first().check();
    expect(await sideways(page)).toBe(0);
    await dialog(page).getByRole("button", { name: "Swap in one step", exact: true }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByRole("status")).toContainText("Swapped in one step");
    await expect(page.getByRole("status")).toContainText(`${out} unloaded, now at: ${SHELF} / `);
    expect(await codeOf("External holder 1")).not.toBe(out);
    expect(await sideways(page)).toBe(0);
  });
});
