import { expect, test, type Page } from "@playwright/test";
import { createProfile } from "./helpers";

// The start page's cards: three cost cards and two stock cards (the spool of the journey is stock), all links into the Costs page. The journey buys one spool at a unit price, logs a print on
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
  test("the cards link into the Costs page, and show a value and a comparison", async ({ page }) => {
    await buyAndPrint(page);

    await page.goto("/");
    const cards = page.locator("a.card[href^='/costs#']");
    await expect(cards).toHaveCount(6);
    await expect(page.locator("a.card[href='/costs#costs-spend']")).toBeVisible();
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
        await expect(cards).toHaveCount(6);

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

// The whole start page with stock on it. The open-spools list shows the spools with the least stock first, so the journey
// adds one spool with a long manufacturer and product name and leaves 10 g on it: it is the first item of the list. A long
// name must be cut short inside its card, never widen the page.
const LONG_MAKER = "Acme Hosszu Nevu Filamentgyar";
const LONG_PRODUCT = "Journey Start Page Long Product Name Metallic Silver Edition";

test.describe.serial("start page with stock", () => {
  test("a spool with a long name is added, and leaves 10 g", async ({ page }) => {
    const profileId = await createProfile(page, { manufacturer: LONG_MAKER, product: LONG_PRODUCT, netWeight: "1000" });
    await page.goto("/purchases/new");
    await page.getByLabel("Seller / shop").fill(SELLER);
    await page
      .getByLabel("Filament (material profile)")
      .first()
      .selectOption({ label: `${LONG_MAKER} · ${LONG_PRODUCT} · 1000 g` });
    await page.getByLabel("Qty").first().fill("1");
    await page.getByLabel("Unit price").first().fill("1000");
    await page.getByRole("button", { name: "Record purchase" }).click();
    await expect(page).toHaveURL(/\/purchases\?ok=/);

    await page.goto(`/filaments/${profileId}`);
    await page.getByLabel(/Log filament used/).click();
    const form = page.locator("details").filter({ has: page.getByLabel(/Log filament used/) });
    await form.getByLabel("Name (the item)").fill("Cards low stock print");
    await form.getByLabel("Used (g)").fill("990");
    await form.getByRole("button", { name: "Log it" }).click();
    await expect(page.getByRole("status")).toContainText("Event recorded");
  });

  for (const lang of ["hu", "en"] as const) {
    test(`the start page in ${lang} at 375, 414, 768 and 1400 px with stock: no sideways scrolling, the long name stays inside its card`, async ({
      page,
      context,
    }) => {
      await context.addCookies([{ name: "fc_lang", value: lang, domain: "127.0.0.1", path: "/" }]);
      for (const width of [375, 414, 768, 1400]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto("/");
        // the stock block is filled, not the empty hint
        await expect(page.getByText(lang === "hu" ? "Készlet anyagtípusonként" : "Stock by material type", { exact: true })).toBeVisible();
        await expect(page.getByText(lang === "hu" ? "Még nincs aktív tekercs" : "No active spool yet")).toHaveCount(0);
        // the long-named spool is in the open-spools list
        const longLink = page.locator("a[href^='/filaments/'][href$='#keszlet']").filter({ hasText: LONG_PRODUCT });
        await expect(longLink.first()).toBeVisible();

        const overflow = await page.evaluate(() => {
          const vw = window.innerWidth;
          const wide = Array.from(document.querySelectorAll("body *"))
            .map((el) => ({ el, right: el.getBoundingClientRect().right }))
            .filter((x) => x.right > vw + 0.5)
            .map((x) => `${x.el.tagName.toLowerCase()}.${String(x.el.className).slice(0, 60)} right=${Math.round(x.right)}`)
            .slice(0, 8);
          return { scroll: document.documentElement.scrollWidth - vw, wide };
        });
        expect(
          overflow.scroll,
          `${width} px, ${lang}: page scrolls sideways; elements past the right edge: ${overflow.wide.join(" | ")}`,
        ).toBeLessThanOrEqual(0);

        const cardBox = await longLink.first().boundingBox();
        expect(
          cardBox && cardBox.x + cardBox.width <= width + 0.5,
          `${width} px, ${lang}: the long-named card is wider than the page`,
        ).toBe(true);
      }
    });
  }
});
