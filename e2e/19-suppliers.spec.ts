import { expect, test, type Page } from "@playwright/test";
import { createProfile } from "./helpers";

// The Suppliers section of the Costs page: where you bought from, compared side by side. A priced purchase shows a seller row
// with real figures; one with no price shows a dash, never NaN or HUF 0. At four widths in Hungarian and English nothing
// spills sideways, and the section has its own anchor.

async function buy(page: Page, opts: { manufacturer: string; product: string; seller: string; unitPrice?: string }): Promise<void> {
  await createProfile(page, { manufacturer: opts.manufacturer, product: opts.product, netWeight: "1000" });
  await page.goto("/purchases/new");
  await page.getByLabel("Seller / shop").fill(opts.seller);
  await page
    .getByLabel("Filament (material profile)")
    .first()
    .selectOption({ label: `${opts.manufacturer} · ${opts.product} · 1000 g` });
  await page.getByLabel("Qty").first().fill("1");
  if (opts.unitPrice) await page.getByLabel("Unit price").first().fill(opts.unitPrice);
  await page.getByRole("button", { name: "Record purchase" }).click();
  await expect(page).toHaveURL(/\/purchases\?ok=/);
}

test.describe.serial("the Suppliers section", () => {
  test("shows a priced seller row with real figures", async ({ page }) => {
    await buy(page, { manufacturer: "Acme Supfil", product: "Journey Supplier PLA", seller: "Journey Supplier Shop", unitPrice: "4000" });

    await page.goto("/costs");
    const section = page.locator("#costs-suppliers");
    await expect(section).toBeVisible();
    await expect(section).toContainText("Journey Supplier Shop");
    await expect(section).toContainText("HUF");
    await expect(section).not.toContainText("NaN");
  });

  test("an unpriced order's seller row shows a dash, never HUF 0", async ({ page }) => {
    await buy(page, { manufacturer: "Acme Dashfil", product: "Journey Dash PLA", seller: "Journey Dash Shop" });

    await page.goto("/costs");
    const section = page.locator("#costs-suppliers");
    const row = section.locator("tr", { hasText: "Journey Dash Shop" });
    await expect(row).toContainText("—");
    const text = await section.innerText();
    expect(text).not.toMatch(/HUF\s0\b/);
    await expect(section).not.toContainText("NaN");
  });

  test("the section has its own anchor", async ({ page }) => {
    await page.goto("/costs#costs-suppliers");
    const section = page.locator("#costs-suppliers");
    await expect(section).toBeVisible();
  });

  for (const lang of ["hu", "en"] as const) {
    for (const width of [375, 414, 768, 1400]) {
      test(`the Suppliers section at ${width} px in ${lang}: no sideways scrolling`, async ({ page, context }) => {
        await context.addCookies([{ name: "fc_lang", value: lang, domain: "127.0.0.1", path: "/" }]);
        await page.setViewportSize({ width, height: 900 });
        await page.goto("/costs");
        const scrolls = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
        expect(scrolls, `/costs scrolls sideways at ${width} px`).toBe(false);
        const section = page.locator("#costs-suppliers");
        await section.scrollIntoViewIfNeeded();
        await expect(section).toBeVisible();
      });
    }
  }
});
