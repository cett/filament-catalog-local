import { expect, test, type Page } from "@playwright/test";
import { createProfile } from "./helpers";

// The start page's cost cards: three links into the Costs page. The journey buys one spool at a unit price, logs a print on
// it, then reads the cards: their links, their values, and their layout in Hungarian and English at four widths, with no text
// that spills out of its card and no sideways scrolling.

const SELLER = "Journey Cards Shop";
const PRINT = "Cards print";

async function buyAndPrint(page: Page): Promise<number> {
  const profileId = await createProfile(page, { manufacturer: "Acme Cardfil", product: "Journey Cards PLA", netWeight: "1000" });
  await page.goto("/purchases/new");
  await page.getByLabel("Seller / shop").fill(SELLER);
  await page.getByLabel("Filament (material profile)").first().selectOption({ label: "Acme Cardfil · Journey Cards PLA · 1000 g" });
  await page.getByLabel("Qty").first().fill("1");
  await page.getByLabel("Unit price").first().fill("1000");
  await page.getByRole("button", { name: "Record purchase" }).click();
  await expect(page).toHaveURL(/\/purchases\?ok=/);

  await page.goto(`/filaments/${profileId}`);
  await page.getByLabel(/Log filament used/).click();
  const form = page.locator("details").filter({ has: page.getByLabel(/Log filament used/) });
  await form.getByLabel("Name (the item)").fill(PRINT);
  await form.getByLabel("Used (g)").fill("100");
  await form.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByRole("status")).toContainText("Event recorded");
  return profileId;
}

test.describe.serial("dashboard cost cards", () => {
  test("the three cards link into the Costs page, and show a value and a comparison", async ({ page }) => {
    await buyAndPrint(page);

    await page.goto("/");
    const cards = page.locator("a.card[href^='/costs#']");
    await expect(cards).toHaveCount(3);
    await expect(page.locator("a.card[href='/costs#costs-monthly']")).toBeVisible();
    await expect(page.locator("a.card[href='/costs#costs-material']")).toBeVisible();
    await expect(page.locator("a.card[href='/costs#costs-print']")).toBeVisible();

    // the monthly card shows money, not a dash: the print has a stored cost, so the running month has a known cost
    const monthCard = page.locator("a.card[href='/costs#costs-monthly']");
    await expect(monthCard.locator("p").nth(1)).toContainText("HUF");
    await expect(monthCard.locator("p").nth(1)).not.toHaveText("—");
    await expect(monthCard).toContainText("so far this month");

    // a click opens the monthly section
    await monthCard.click();
    await expect(page).toHaveURL(/\/costs#costs-monthly$/);
  });

  for (const lang of ["hu", "en"] as const) {
    for (const width of [375, 414, 768, 1400]) {
      test(`the cards at ${width} px in ${lang}: no text leaves its card, no sideways scrolling`, async ({ page, context }) => {
        await context.addCookies([{ name: "fc_lang", value: lang, domain: "127.0.0.1", path: "/" }]);
        await page.setViewportSize({ width, height: 900 });
        await page.goto("/");
        const cards = page.locator("a.card[href^='/costs#']");
        await expect(cards).toHaveCount(3);

        const sideways = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(sideways).toBeLessThanOrEqual(0);

        const rects = await cards.evaluateAll((els) =>
          els.map((card) => {
            const c = card.getBoundingClientRect();
            const texts = Array.from(card.querySelectorAll("p")).map((p) => {
              const r = p.getBoundingClientRect();
              return { text: p.textContent ?? "", left: r.left, right: r.right, top: r.top, bottom: r.bottom };
            });
            return { left: c.left, right: c.right, top: c.top, bottom: c.bottom, texts };
          }),
        );
        for (const card of rects) {
          for (const t of card.texts) {
            // a line may wrap, but never out of the card
            expect(t.left, `"${t.text}" leaves its card on the left`).toBeGreaterThanOrEqual(card.left - 0.5);
            expect(t.right, `"${t.text}" leaves its card on the right`).toBeLessThanOrEqual(card.right + 0.5);
            expect(t.bottom, `"${t.text}" leaves its card at the bottom`).toBeLessThanOrEqual(card.bottom + 0.5);
          }
          // the lines of one card stack: none of them overlaps another
          for (let i = 0; i < card.texts.length; i++) {
            for (let j = i + 1; j < card.texts.length; j++) {
              const a = card.texts[i];
              const b = card.texts[j];
              const overlap = a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
              expect(overlap, `"${a.text}" and "${b.text}" overlap`).toBe(false);
            }
          }
        }
      });
    }
  }
});
