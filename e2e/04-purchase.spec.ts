import { expect, test, type Page } from "@playwright/test";
import { createProfile } from "./helpers";

// Journey 4: a purchase with items. One order, two profiles, shipping and a discount: the form calculates the total, the
// record creates one spool per piece, and the actual price of a spool is the unit price plus its share of the shipping minus
// its share of the discount. Deleting the purchase takes its spools with it. The journey makes its own profiles.
//
// The numbers are chosen so that the shares come out even: 3 pieces share a shipping of 9 (3 each); the discount of 7 is
// shared by value (items 2 x 20 and 1 x 30, so 2 on a spool of the first and 3 on the second).

const SELLER = "Journey Shop";
let plaId = 0;
let petgId = 0;

/** The purchase card of this journey on the purchases page. */
const card = (page: Page) => page.locator("article").filter({ hasText: SELLER });

test.describe.serial("purchase", () => {
  test("two profiles to buy", async ({ page }) => {
    plaId = await createProfile(page, { manufacturer: "Acme Testfil", product: "Journey Buy PLA" });
    petgId = await createProfile(page, { manufacturer: "Acme Testfil", product: "Journey Buy PETG", family: "PETG" });
    expect(plaId).not.toBe(petgId);
  });

  test("an item without a profile is stopped by the browser", async ({ page }) => {
    await page.goto("/purchases/new");
    await page.getByLabel("Seller / shop").fill(SELLER);
    await page.getByRole("button", { name: "Record purchase" }).click();

    await expect(page).toHaveURL(/\/purchases\/new$/);
    await expect(page.getByText("Purchase recorded")).toHaveCount(0);
  });

  test("the form calculates the total of items, shipping and discount", async ({ page }) => {
    await page.goto("/purchases/new");
    await fillOrder(page);
    await expect(page.getByText("calculated total: 72 HUF")).toBeVisible();
  });

  test("recording it creates one spool per piece and lists the purchase", async ({ page }) => {
    await page.goto("/purchases/new");
    await fillOrder(page);
    await page.getByRole("button", { name: "Record purchase" }).click();

    await expect(page).toHaveURL(/\/purchases\?ok=/);
    await expect(page.getByRole("status")).toContainText("Purchase recorded, spools created");
    const purchase = card(page);
    await expect(purchase).toHaveCount(1);
    await expect(purchase).toContainText("3 spools");
    await expect(purchase).toContainText("Journey Buy PLA");
    await expect(purchase).toContainText("Journey Buy PETG");
    await expect(purchase).toContainText("2 pcs");
    await expect(purchase).toContainText("1 pcs");
  });

  test("the actual price of a spool is its price plus its shipping share minus its discount share", async ({ page }) => {
    const purchase = card(page);
    await page.goto("/purchases");
    // first item: 20 + 3 - 2 = 21 a piece; second item: 30 + 3 - 3 = 30 a piece
    await expect(purchase.locator("li").filter({ hasText: "Journey Buy PLA" })).toContainText(/actual:\s*\D*21(\.00)?\D*\/pc/);
    await expect(purchase.locator("li").filter({ hasText: "Journey Buy PETG" })).toContainText(/actual:\s*\D*30(\.00)?\D*\/pc/);
  });

  test("the profile page shows the two new spools, sealed", async ({ page }) => {
    await page.goto(`/filaments/${plaId}`);
    await expect(page.locator("#keszlet li")).toHaveCount(2);
    for (const spool of await page.locator("#keszlet li").all()) {
      // the status badge is the first badge of a spool (the others say where a price comes from)
      await expect(spool.locator(".badge").first()).toHaveText("Sealed");
    }
  });

  test("editing shows what changes first, and nothing is saved before the approval", async ({ page }) => {
    await page.goto("/purchases");
    await card(page).getByRole("link", { name: "Edit" }).click();
    await expect(page).toHaveURL(/\/purchases\/\d+\/edit$/);
    // prefilled from the stored purchase
    await expect(page.getByLabel("Seller / shop")).toHaveValue(SELLER);
    await expect(page.getByLabel("Qty").first()).toHaveValue("2");
    await expect(page.getByLabel("Unit price").first()).toHaveValue("20");
    await editPla(page);
    await page.getByRole("button", { name: "Continue to the summary" }).click();

    await expect(page.getByRole("heading", { name: "You are about to change this" })).toBeVisible();
    await expect(page.getByText("1 new sealed spool will be created")).toBeVisible();
    await expect(page.getByTestId("purchase-review-costs")).toContainText("Purchase total");
    // the summary is not a save: the list still has the old purchase
    await page.goto("/purchases");
    await expect(card(page)).toContainText("3 spools");
    await expect(card(page).locator("li").filter({ hasText: "Journey Buy PLA" })).toContainText("2 pcs");
  });

  test("going back from the summary keeps what was typed", async ({ page }) => {
    await page.goto("/purchases");
    await card(page).getByRole("link", { name: "Edit" }).click();
    await editPla(page);
    await page.getByRole("button", { name: "Continue to the summary" }).click();
    await page.getByRole("button", { name: "Back to editing" }).click();

    await expect(page.getByRole("heading", { name: "You are about to change this" })).toHaveCount(0);
    await expect(page.getByLabel("Qty").first()).toHaveValue("3");
    await expect(page.getByLabel("Unit price").first()).toHaveValue("25");
  });

  test("approving saves the new price and the new spool count", async ({ page }) => {
    await page.goto("/purchases");
    await card(page).getByRole("link", { name: "Edit" }).click();
    await editPla(page);
    await page.getByRole("button", { name: "Continue to the summary" }).click();
    await page.getByRole("button", { name: "Approve and save" }).click();

    await expect(page).toHaveURL(/\/purchases\?ok=/);
    await expect(page.getByRole("status")).toContainText("Purchase updated");
    await expect(card(page)).toContainText("4 spools");
    await expect(card(page).locator("li").filter({ hasText: "Journey Buy PLA" })).toContainText("3 pcs");
    await page.goto(`/filaments/${plaId}`);
    await expect(page.locator("#keszlet li")).toHaveCount(3);
  });

  test("an item with a spool in use is closed, and the reason says why", async ({ page }) => {
    await page.goto(`/filaments/${petgId}`);
    await page
      .getByLabel(/Log filament used/)
      .first()
      .click();
    const form = page
      .locator("details")
      .filter({ has: page.getByLabel(/Log filament used/) })
      .first();
    await form.getByLabel("Name (the item)").fill("Test print");
    await form.getByLabel("Used (g)").fill("50");
    await form.getByRole("button", { name: "Log it" }).click();
    await expect(page.getByRole("status")).toContainText("Event recorded");

    await page.goto("/purchases");
    await card(page).getByRole("link", { name: "Edit" }).click();
    const locks = page.getByTestId("purchase-item-locks");
    await expect(locks).toHaveCount(1);
    await expect(locks).toContainText("The product cannot be changed: 1 spool is already in use");
    await expect(locks).toContainText("The item cannot be removed");
    await expect(page.getByLabel("Filament (material profile)").nth(1)).toBeDisabled();
    await expect(page.getByRole("button", { name: "Delete item 2" })).toBeDisabled();
    // the other item is open
    await expect(page.getByLabel("Filament (material profile)").first()).toBeEnabled();
    await expect(page.getByRole("button", { name: "Delete item 1" })).toBeEnabled();
  });

  test("a spool started elsewhere after the summary stops the save and the summary is rebuilt", async ({ page }) => {
    await page.goto("/purchases");
    await card(page).getByRole("link", { name: "Edit" }).click();
    await page.getByLabel("Qty").first().fill("1"); // 3 -> 1: two untouched PLA spools would be deleted
    await page.getByRole("button", { name: "Continue to the summary" }).click();
    await expect(page.getByTestId("review-delete")).toContainText("2 spools will be deleted");

    // meanwhile, in another tab, one of the PLA spools is started
    const other = await page.context().newPage();
    await other.goto(`/filaments/${plaId}`);
    await other
      .getByLabel(/Log filament used/)
      .first()
      .click();
    const used = other
      .locator("details")
      .filter({ has: other.getByLabel(/Log filament used/) })
      .first();
    await used.getByLabel("Name (the item)").fill("Test print");
    await used.getByLabel("Used (g)").fill("10");
    await used.getByRole("button", { name: "Log it" }).click();
    await expect(other.getByRole("status")).toContainText("Event recorded");
    await other.close();

    await page.getByRole("button", { name: "Approve and save" }).click();
    // (the route announcer of the framework is an alert too, so the alert of the summary is scoped)
    await expect(page.getByTestId("purchase-update-review").getByRole("alert")).toContainText("The data changed in the meantime");
    await expect(page.getByRole("heading", { name: "You are about to change this" })).toBeVisible();
    // nothing was changed or deleted: the purchase is as the approved edit left it
    await page.goto("/purchases");
    await expect(card(page)).toContainText("4 spools");
    await expect(card(page).locator("li").filter({ hasText: "Journey Buy PLA" })).toContainText("3 pcs");
  });

  test("deleting the purchase takes its spools with it", async ({ page }) => {
    await page.goto("/purchases");
    const purchase = card(page);
    await purchase.getByText("Delete…").click();
    await purchase.getByRole("button", { name: "Delete purchase and its spools" }).click();

    await expect(page.getByRole("status")).toContainText("Purchase deleted");
    await expect(card(page)).toHaveCount(0);
    await page.goto(`/filaments/${plaId}`);
    await expect(page.locator("#keszlet li")).toHaveCount(0);
    await page.goto(`/filaments/${petgId}`);
    await expect(page.locator("#keszlet li")).toHaveCount(0);
  });
});

/** The edit of the journey: the PLA item goes from 2 pieces at 20 to 3 pieces at 25. */
async function editPla(page: Page): Promise<void> {
  await page.getByLabel("Qty").first().fill("3");
  await page.getByLabel("Unit price").first().fill("25");
}

/** Fills the order form: 2 x the PLA at 20, 1 x the PETG at 30, shipping 9, discount 7, in the system currency (HUF here). */
async function fillOrder(page: Page): Promise<void> {
  await page.getByLabel("Seller / shop").fill(SELLER);
  await page.getByLabel("Total shipping").fill("9");
  await page.getByLabel("Discount").first().fill("7");

  await page.getByLabel("Filament (material profile)").first().selectOption({ label: "Acme Testfil · Journey Buy PLA" });
  await page.getByLabel("Qty").first().fill("2");
  await page.getByLabel("Unit price").first().fill("20");

  await page.getByRole("button", { name: "+ Item" }).click();
  await page.getByLabel("Filament (material profile)").nth(1).selectOption({ label: "Acme Testfil · Journey Buy PETG" });
  await page.getByLabel("Qty").nth(1).fill("1");
  await page.getByLabel("Unit price").nth(1).fill("30");
}
