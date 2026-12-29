import { expect, test, type Page } from "@playwright/test";
import { createProfile } from "./helpers";

// Journey 29: the Slots tab. A slot is made on the Tree tab and an external holder on the Slots tab, a spool is loaded, taken
// out and put back by the undo, marked used up, and at phone width nothing scrolls sideways. The journey uses its own names.

const PRINTER = "Slot Printer";
const SHELF = "Slot Shelf";
const HOLDER = `${PRINTER} / External holder 1`;

const dialog = (page: Page) => page.getByRole("dialog");
const status = (page: Page) => page.getByRole("status");
const holder = (page: Page) => page.getByRole("region", { name: `External holders: ${PRINTER}` });
const card = (page: Page) => holder(page).getByRole("article", { name: "External holder 1" });
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function newRoot(page: Page, name: string, kind: string) {
  await page.goto("/locations");
  await page.getByRole("button", { name: /^\+ (First place|New top-level place)$/ }).click();
  await dialog(page).locator('input[name="name"]').fill(name);
  await dialog(page).locator('select[name="kind"]').selectOption(kind);
  await dialog(page).getByRole("button", { name: "Create" }).click();
  await expect(status(page)).toHaveText(`Created: ${name}`);
}

/** The code of the spool the card holds, read from its link. */
const codeOn = async (page: Page) => (await card(page).getByRole("link").first().textContent())!;

test.describe.serial("slots", () => {
  let code = "";

  test("a printer gets an external holder, and a spool is loaded into it", async ({ page }) => {
    await newRoot(page, SHELF, "shelf");
    await newRoot(page, PRINTER, "printer");

    await createProfile(page, { manufacturer: "Acme Testfil", product: "Journey Slot PLA", netWeight: "1000" });
    await page.getByText("Add spool without a purchase").click();
    const add = page.locator("form").filter({ has: page.getByRole("button", { name: "Add spool" }) });
    await add.getByRole("button", { name: /^Location/ }).click();
    await add.getByRole("combobox", { name: "Search the places" }).fill(SHELF);
    await add.getByRole("combobox", { name: "Search the places" }).press("Enter");
    await add.getByRole("button", { name: "Add spool" }).click();
    await expect(page.getByText("Spool added")).toBeVisible();

    await page.goto("/locations");
    await page.getByRole("tab", { name: "Slots" }).click();
    await expect(page.getByRole("tab", { name: "Slots" })).toHaveAttribute("aria-selected", "true");
    await holder(page)
      .getByRole("button", { name: /External holder/ })
      .click();
    await expect(card(page)).toContainText("free");

    await card(page).getByRole("button", { name: "Load" }).click();
    // only this journey's spool: the database is shared with the earlier ones
    await dialog(page).getByRole("textbox").fill("Journey Slot PLA");
    await dialog(page).getByRole("radio").check();
    await dialog(page).getByRole("button", { name: "Load" }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(status(page)).toContainText(`loaded into External holder 1, opened today.`);
    await expect(card(page)).toContainText(`Returns to: ${SHELF}`);
    code = await codeOn(page);
  });

  test("an unload is undone, and the home of the spool stays what it was", async ({ page }) => {
    await page.goto("/locations?tab=slots");
    await card(page).getByRole("button", { name: "Unload" }).click();
    await dialog(page).getByRole("combobox").selectOption({ label: PRINTER });
    await dialog(page).getByRole("textbox").fill("640");
    await dialog(page).getByRole("button", { name: "Unload" }).click();
    await expect(status(page)).toContainText(`${code} unloaded, now at: ${PRINTER}.`);
    await expect(card(page)).toContainText("free");

    await status(page).getByRole("button", { name: "Undo" }).click();
    await expect(status(page)).toHaveText("Undone.");
    await expect(card(page)).toContainText("loaded");
    await expect(card(page)).toContainText(`Returns to: ${SHELF}`);
  });

  test("a taken slot cannot be picked for another spool", async ({ page }) => {
    await page.goto("/locations?tab=slots");
    await card(page).getByRole("link").first().click();
    await page.getByText("Add spool without a purchase").click();
    const add = page.locator("form").filter({ has: page.getByRole("button", { name: "Add spool" }) });
    await add.getByRole("button", { name: /^Location/ }).click();
    const taken = add.getByRole("option", { name: new RegExp(HOLDER) });
    await expect(taken).toContainText(`taken: ${code}`);
    await expect(taken).toHaveAttribute("aria-disabled", "true");
  });

  test("used up frees the slot, on a phone too", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto("/locations?tab=slots");
    await expect(card(page)).toContainText(code);
    expect(await sideways(page)).toBe(0);

    await card(page).getByRole("button", { name: "Swap" }).click();
    await expect(dialog(page)).toContainText("Leaves the slot");
    expect(await sideways(page)).toBe(0);
    await page.keyboard.press("Escape");

    await card(page).getByRole("button", { name: "Used up" }).click();
    await expect(status(page)).toContainText(`${code} is used up.`);
    await expect(card(page)).toContainText(`The used-up ${code} is still in it.`);
    await expect(card(page).getByRole("button", { name: "Load" })).toBeVisible();
  });
});
