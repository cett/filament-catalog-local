import { expect, test, type Page } from "@playwright/test";
import { createProfile } from "./helpers";

// Journey 22: the purchase form offers the seller and the location of the earlier purchases (a drop-down, typing a new value is
// still allowed), and carries an optional shop address. A new purchase starts the address from the seller's latest purchase with
// one; the edit form keeps the stored address. The purchases list links the address. The journey makes its own profile and uses
// names of its own, because the journeys share one database.

const SELLER = "Journey Suggest Shop";
const LOCATION = "Journey Shelf 22";
const URL_STORED = "https://shop.example/journey-22";
const URL_TYPED = "https://other.example/typed-22";
const URL_LONG = "https://a-long-shop-host-for-the-layout-check.example/" + "x".repeat(140);

const profileName = "Journey Suggest PLA";

/** Collects the console errors and the uncaught page errors of the page from now on. */
function watchErrors(page: Page): string[] {
  const seen: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") seen.push(`console.error: ${m.text()}`);
  });
  page.on("pageerror", (e) => seen.push(`pageerror: ${e.message}`));
  return seen;
}

/** The new purchase form, filled with one item of the journey's profile. */
async function fillPurchase(page: Page, opts: { seller: string; url?: string; location?: string }): Promise<void> {
  await page.goto("/purchases/new");
  await page.getByLabel("Seller / shop").fill(opts.seller);
  if (opts.url !== undefined) await page.getByLabel("Shop URL").fill(opts.url);
  if (opts.location !== undefined) await page.getByLabel("Location (for the new spools)").fill(opts.location);
  await page
    .getByLabel("Filament (material profile)")
    .first()
    .selectOption({ label: `Acme Suggest · ${profileName}` });
  await page.getByLabel("Qty").first().fill("1");
  await page.getByLabel("Unit price").first().fill("10");
}

test.describe.serial("purchase suggestions and the shop address", () => {
  test.beforeEach(async ({ context, page }) => {
    await context.addCookies([{ name: "fc_lang", value: "en", domain: "127.0.0.1", path: "/" }]);
    await page.goto("/");
    const english = page.getByRole("button", { name: /^English/ });
    if (await english.isVisible().catch(() => false)) await english.click();
  });

  test("the journey's profile is created", async ({ page }) => {
    const id = await createProfile(page, { manufacturer: "Acme Suggest", product: profileName });
    expect(id).toBeGreaterThan(0);
  });

  test("a purchase with a seller, a location and a shop address is recorded", async ({ page }) => {
    await fillPurchase(page, { seller: SELLER, url: URL_STORED, location: LOCATION });
    await page.getByRole("button", { name: "Record purchase" }).click();
    await expect(page).toHaveURL(/\/purchases\?ok=/);
    await expect(page.locator('a[href="' + URL_STORED + '"]')).toHaveCount(1);
  });

  test("the new form offers the seller and the location of the earlier purchase, once each", async ({ page }) => {
    await page.goto("/purchases/new");
    await expect(page.locator(`datalist#sug-seller option[value="${SELLER}"]`)).toHaveCount(1);
    await expect(page.locator(`datalist#sug-location option[value="${LOCATION}"]`)).toHaveCount(1);
    await expect(page.getByLabel("Seller / shop")).toHaveAttribute("list", "sug-seller");
    await expect(page.getByLabel("Location (for the new spools)")).toHaveAttribute("list", "sug-location");
  });

  test("picking the seller fills the shop address from the earlier purchase", async ({ page }) => {
    await page.goto("/purchases/new");
    await page.getByLabel("Seller / shop").fill(SELLER);
    await expect(page.getByLabel("Shop URL")).toHaveValue(URL_STORED);
  });

  test("a typed address is kept: the list shows the typed link, not the prefill", async ({ page }) => {
    await fillPurchase(page, { seller: SELLER, url: URL_TYPED });
    await page.getByRole("button", { name: "Record purchase" }).click();
    await expect(page).toHaveURL(/\/purchases\?ok=/);
    await expect(page.locator('a[href="' + URL_TYPED + '"]')).toHaveCount(1);
  });

  test("the edit form changes only the seller and keeps the stored address", async ({ page }) => {
    await page.goto("/purchases");
    const card = page.locator("article").filter({ has: page.locator('a[href="' + URL_TYPED + '"]') });
    await card.getByRole("link", { name: "Edit" }).click();
    await expect(page.getByLabel("Shop URL")).toHaveValue(URL_TYPED);
    await page.getByLabel("Seller / shop").fill("Journey Suggest Shop B");
    await expect(page.getByLabel("Shop URL")).toHaveValue(URL_TYPED);
    await page.getByRole("button", { name: "Continue to the summary" }).click();
    await page.getByRole("button", { name: "Approve and save" }).click();
    await expect(page).toHaveURL(/\/purchases\?ok=/);
    await expect(page.locator('a[href="' + URL_TYPED + '"]')).toHaveCount(1);
  });

  test("a long address does not widen the purchases list at 375 px", async ({ page }) => {
    await fillPurchase(page, { seller: "Journey Long Shop", url: URL_LONG });
    await page.getByRole("button", { name: "Record purchase" }).click();
    await expect(page).toHaveURL(/\/purchases\?ok=/);
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto("/purchases");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test("the three pages load without console errors, in Hungarian and in English", async ({ context, page }) => {
    const errors = watchErrors(page);
    for (const lang of ["hu", "en"] as const) {
      await context.addCookies([{ name: "fc_lang", value: lang, domain: "127.0.0.1", path: "/" }]);
      await page.goto("/purchases/new");
      await expect(page.locator(`datalist#sug-seller option[value="${SELLER}"]`)).toHaveCount(1);
      await page.goto("/purchases");
      const edit = page.locator('a[href$="/edit"]').first();
      await edit.waitFor();
      const href = await edit.getAttribute("href");
      await page.goto(href!);
      await expect(page.getByLabel(/Shop URL|Bolt webcíme/)).toBeVisible();
    }
    expect(errors).toEqual([]);
  });
});
