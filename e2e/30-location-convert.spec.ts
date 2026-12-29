import path from "node:path";
import Database from "better-sqlite3";
import { expect, test, type Page } from "@playwright/test";
import { createProfile } from "./helpers";

// Journey 30: a location typed before the storage tree existed is taken over, at phone width. The bar on the Locations page
// leads there, a changed choice makes the preview out of date, and one apply makes the place and the bag.

const TEXT = "Journey Attic";

const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** The forms offer places only once there is one, so an old text is put straight into the database. */
function typeOldLocation(product: string): void {
  const db = new Database(path.join(process.env.E2E_DATA_DIR!, "e2e.db"));
  try {
    const changed = db
      .prepare(
        "UPDATE spools SET location = ?, location_id = NULL, storage_method = 'Journey Vacuum' " +
          "WHERE profile_id IN (SELECT id FROM material_profiles WHERE product_name = ?)",
      )
      .run(TEXT, product).changes;
    expect(changed).toBe(1);
  } finally {
    db.close();
  }
}

test("a text location becomes a place with a bag", async ({ page }) => {
  await createProfile(page, { manufacturer: "Acme Testfil", product: "Journey Convert PLA", netWeight: "1000" });
  await page.getByText("Add spool without a purchase").click();
  const add = page.locator("form").filter({ has: page.getByRole("button", { name: "Add spool" }) });
  await add.getByRole("button", { name: "Add spool" }).click();
  await expect(page.getByText("Spool added")).toBeVisible();
  typeOldLocation("Journey Convert PLA");

  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/locations");
  await expect(page.getByText(/^Spools whose location is still only a text: \d+$/)).toBeVisible();
  await page.getByRole("link", { name: "Take over locations" }).last().click();
  await expect(page.getByRole("heading", { level: 1, name: "Take over locations" })).toBeVisible();

  // the database is shared with the earlier journeys: their texts stay as they are
  const actions = page.getByRole("combobox", { name: /^Action: / });
  for (const select of await actions.all()) await select.selectOption("keep");
  const mine = page.getByRole("combobox", { name: `Action: ${TEXT}` });
  // the text is a future place name: it is shown as typed, in the colour of the other cells
  const header = page.getByRole("rowheader", { name: TEXT, exact: true });
  await expect(header).toHaveCSS("text-transform", "none");
  const colour = (el: Element) => getComputedStyle(el).color;
  expect(await header.evaluate(colour)).toBe(await header.locator("xpath=following-sibling::td[1]").evaluate(colour));
  await mine.selectOption("new_root");
  await page.getByRole("checkbox", { name: /Journey Vacuum/ }).check();

  const preview = page.getByRole("button", { name: "Make a preview" });
  const apply = page.getByRole("button", { name: "Apply in one step" });
  await expect(apply).toBeDisabled();
  await preview.click();
  await expect(apply).toBeEnabled();

  await mine.selectOption("keep");
  await expect(page.getByText("The choice has changed, so the preview is out of date.", { exact: false })).toBeVisible();
  await expect(apply).toBeDisabled();
  await mine.selectOption("new_root");
  await preview.click();
  expect(await sideways(page)).toBe(0);
  await apply.click();

  await expect(page.getByRole("status")).toContainText("Done in one transaction. New places: 1, spools linked: 1, new bags: 1.");
  await expect(mine).toHaveCount(0);
  expect(await sideways(page)).toBe(0);
  await page.getByRole("link", { name: "Open the Locations page" }).click();
  await expect(page.getByRole("link", { name: new RegExp(`^${TEXT}`) }).first()).toBeVisible();
});
