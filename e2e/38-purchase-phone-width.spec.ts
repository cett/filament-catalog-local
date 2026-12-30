import { expect, test, type Page } from "@playwright/test";
import { createProfile } from "./helpers";

// Journey 38: the purchases table of a filament page at phone width. The journey makes its own profile and its own purchase, with a
// long seller, a long order ID (without a space, so it cannot wrap) and two items: the table row is wider than a 360 or a 390 px
// screen. The page must not scroll sideways, the section stays inside the screen, and the table scrolls inside its own box. The data
// is made here, so the journey does not depend on the demo data, which journey 06 removes.

const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const width of [360, 390]) {
  test.describe(`the purchases table at ${width} px`, () => {
    test.use({ viewport: { width, height: 740 } });

    test("the page does not scroll sideways, and the section stays on the screen", async ({ page }) => {
      const run = `${Date.now()}`;
      const product = `Journey Width PLA ${run}`;
      // a long seller with spaces: the spool rows of the same column show it too, and those rows wrap it
      const seller = `${run} Journey width shop with a long seller name that wraps over several lines`;
      const orderId = `ORDER-${run}-PHONE-WIDTH-REFERENCE-THAT-CANNOT-WRAP`;

      const profileId = await createProfile(page, { manufacturer: "Acme Testfil", product });
      await page.goto("/purchases/new");
      await page.getByLabel("Seller / shop", { exact: true }).fill(seller);
      await page.getByLabel("Order ID", { exact: true }).fill(orderId);
      await page
        .getByLabel("Filament (material profile)")
        .first()
        .selectOption({ label: `Acme Testfil · ${product}` });
      await page.getByLabel("Qty").first().fill("2");
      await page.getByLabel("Unit price").first().fill("20");
      await page.getByRole("button", { name: "+ Item" }).click();
      await page
        .getByLabel("Filament (material profile)")
        .nth(1)
        .selectOption({ label: `Acme Testfil · ${product}` });
      await page.getByLabel("Qty").nth(1).fill("1");
      await page.getByLabel("Unit price").nth(1).fill("25");
      await page.getByRole("button", { name: "Record purchase" }).click();
      await expect(page).toHaveURL(/\/purchases\?ok=/);

      await page.goto(`/filaments/${profileId}`);
      const section = page.locator("#vasarlasok");
      await expect(section.locator("tbody tr")).toHaveCount(2);
      await expect(section.locator("table")).toBeVisible();
      expect(await sideways(page)).toBe(0);
      const box = await section.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width + 0.5);
    });
  });
}
