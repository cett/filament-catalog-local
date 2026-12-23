import { expect, test, type Page } from "@playwright/test";
import { createProfile } from "./helpers";

// The Spend section of the Costs page and the Spend card of the start page. A purchase dated today with a unit price is spend:
// both must show money, link to the section, and at four widths in Hungarian and English nothing spills sideways.

const SELLER = "Journey Spend Shop";

async function buy(page: Page): Promise<void> {
  await createProfile(page, { manufacturer: "Acme Spendfil", product: "Journey Spend PLA", netWeight: "1000" });
  await page.goto("/purchases/new");
  await page.getByLabel("Seller / shop").fill(SELLER);
  await page.getByLabel("Filament (material profile)").first().selectOption({ label: "Acme Spendfil · Journey Spend PLA · 1000 g" });
  await page.getByLabel("Qty").first().fill("2");
  await page.getByLabel("Unit price").first().fill("1000");
  await page.getByRole("button", { name: "Record purchase" }).click();
  await expect(page).toHaveURL(/\/purchases\?ok=/);
}

test.describe.serial("the spend section and card", () => {
  test("the section shows the spend, and the start card links to it", async ({ page }) => {
    await buy(page);

    await page.goto("/costs");
    const section = page.locator("#costs-spend");
    await expect(section).toBeVisible();
    await expect(section).toContainText("HUF");
    await expect(section).not.toContainText("NaN");

    await page.goto("/");
    const card = page.locator("a.card[href='/costs#costs-spend']");
    await expect(card).toContainText("HUF");
    await card.click();
    await expect(page).toHaveURL(/\/costs#costs-spend$/);
  });

  test("an order of unknown value is named under the table, and its month is a lower bound", async ({ page }) => {
    await createProfile(page, { manufacturer: "Acme Unknownfil", product: "Journey Unknown PLA", netWeight: "1000" });
    await page.goto("/purchases/new");
    await page.getByLabel("Seller / shop").fill("Journey Unknown Shop");
    await page.getByLabel("Filament (material profile)").first().selectOption({ label: "Acme Unknownfil · Journey Unknown PLA · 1000 g" });
    await page.getByLabel("Qty").first().fill("1");
    await page.getByRole("button", { name: "Record purchase" }).click();
    await expect(page).toHaveURL(/\/purchases\?ok=/);

    await page.goto("/costs");
    const section = page.locator("#costs-spend");
    await expect(section).toContainText("at least");
    await expect(section).toContainText("is unknown and is not in the spend");
    await expect(section).not.toContainText("NaN");
  });

  for (const lang of ["hu", "en"] as const) {
    for (const width of [375, 414, 768, 1400]) {
      test(`the spend card and section at ${width} px in ${lang}: no sideways scrolling`, async ({ page, context }) => {
        await context.addCookies([{ name: "fc_lang", value: lang, domain: "127.0.0.1", path: "/" }]);
        await page.setViewportSize({ width, height: 900 });
        for (const path of ["/", "/costs"]) {
          await page.goto(path);
          const scrolls = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
          expect(scrolls, `${path} scrolls sideways at ${width} px`).toBe(false);
        }
        await page.goto("/costs");
        const section = page.locator("#costs-spend");
        await section.scrollIntoViewIfNeeded();
        await expect(section).toBeVisible();
      });
    }
  }
});
