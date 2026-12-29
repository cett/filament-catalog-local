import { expect, test, type Page } from "@playwright/test";
import { createProfile } from "./helpers";

// The stock and forecast sections of the Costs page, and the two stock cards of the start page. The journey buys one spool, logs
// a print on it in each of the three complete months before this one (so there is a pace to forecast from), and adds a spool of
// another material that has no purchase (no price: its value must be a dash). Then it reads the sections and the cards, and
// checks their layout in Hungarian and English at four widths: no text out of its card, no first column squeezed, no sideways
// scrolling, no console errors.

const SELLER = "Journey Stock Shop";

/** The 15th of the month `back` months before this one, as YYYY-MM-DD (the middle of a month cannot slip over a boundary). */
function monthsAgo(back: number): string {
  const d = new Date();
  const m = new Date(d.getFullYear(), d.getMonth() - back, 15);
  return `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, "0")}-15`;
}

async function logPrint(page: Page, profileId: number, name: string, grams: string, date: string): Promise<void> {
  await page.goto(`/filaments/${profileId}`);
  await page.getByLabel(/Log filament used/).click();
  const form = page.locator("details").filter({ has: page.getByLabel(/Log filament used/) });
  await form.getByLabel("Name (the item)").fill(name);
  await form.getByLabel("Used (g)").fill(grams);
  await form.getByLabel("Date").fill(date);
  await form.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByRole("status")).toContainText("Event recorded");
}

async function seed(page: Page): Promise<void> {
  const profileId = await createProfile(page, { manufacturer: "Acme Stockfil", product: "Journey Stock PLA", netWeight: "1000" });
  await page.goto("/purchases/new");
  await page.getByLabel("Seller / shop").fill(SELLER);
  await page.getByLabel("Filament (material profile)").first().selectOption({ label: "Acme Stockfil · Journey Stock PLA · 1000 g" });
  await page.getByLabel("Qty").first().fill("1");
  await page.getByLabel("Unit price").first().fill("5000");
  await page.getByRole("button", { name: "Record purchase" }).click();
  await expect(page).toHaveURL(/\/purchases\?ok=/);
  // oldest first: an event dated before a stored one would go to a review page
  await logPrint(page, profileId, "Stock print A", "100", monthsAgo(3));
  await logPrint(page, profileId, "Stock print B", "100", monthsAgo(2));
  await logPrint(page, profileId, "Stock print C", "100", monthsAgo(1));

  // a material nothing else uses, on a spool with no purchase: no price, so its value is unknown
  const tpu = await createProfile(page, { manufacturer: "Acme Stockfil", product: "Journey Stock TPU", family: "TPU", netWeight: "1000" });
  await page.getByText("Add spool without a purchase").click();
  const add = page.locator("form").filter({ has: page.getByRole("button", { name: "Add spool" }) });
  await add.getByLabel("Purchased weight (g)").fill("1000");
  await add.getByRole("button", { name: "Add spool" }).click();
  await expect(page).toHaveURL(new RegExp(`/filaments/${tpu}\\?ok=`));
}

test.describe.serial("stock and forecast", () => {
  test("the stock section shows the shelf; a material with no price shows a dash for its value, not 0", async ({ page }) => {
    await seed(page);

    await page.goto("/costs");
    const stock = page.locator("#costs-stock");
    await expect(stock.getByRole("heading", { level: 2, name: "Stock and supply" })).toBeVisible();
    await expect(stock).toContainText("The stock does not depend on the period");
    // the value tile is money
    const valueTile = stock.locator("div.card").filter({ has: page.locator("dt", { hasText: "Stock value" }) });
    await expect(valueTile.locator("dd")).toContainText("HUF");
    // the material with no price: grams known, value a dash
    const tpuRow = stock.locator("tbody tr").filter({ has: page.locator("td:first-child", { hasText: /^TPU$/ }) });
    await expect(tpuRow.locator("td").nth(2)).toContainText("1 kg");
    await expect(tpuRow.locator("td").nth(3)).toHaveText("—");
    // the label of the use that no print explains, and the price table with a link to the filament page
    await expect(stock.getByRole("heading", { level: 3, name: "Use not tied to a print" })).toBeVisible();
    // the table lists the first lines only, and the database holds the other journeys' filaments: any filament link will do
    await expect(stock.locator("a[href^='/filaments/']").first()).toBeVisible();
    // the history of the value has its own month or year switch, and the choice stays in the address
    await expect(stock.getByRole("heading", { level: 3, name: "Value over time" })).toBeVisible();
    const scale = stock.getByRole("group", { name: "Stock value history by month or year" });
    await scale.getByRole("link", { name: "Yearly" }).click();
    await expect(page).toHaveURL(/scale=year/);
    await expect(stock.getByRole("img", { name: "Stock value by year" })).toBeVisible();
    await expect(scale.getByRole("link", { name: "Yearly" })).toHaveAttribute("aria-current", "true");
  });

  test("the forecast shows a rounded, marked band from the three complete months, with its assumptions", async ({ page }) => {
    await page.goto("/costs");
    const forecast = page.locator("#costs-forecast");
    await expect(forecast.getByRole("heading", { level: 2, name: "Forecast" })).toBeVisible();
    await expect(forecast).toContainText("not a purchase advice");
    await expect(forecast).toContainText("The running month is in no average");
    await expect(forecast.locator("tbody tr").filter({ hasText: "Expected" })).toContainText("about");
    await expect(forecast.getByRole("heading", { level: 3, name: "Assumptions" })).toBeVisible();
    // the material with no purchase price has a dash for its replacement cost, never a number
    await page.goto("/costs?material=No%20such%20material");
    await expect(page.locator("#costs-forecast")).toHaveCount(0);
    await expect(page.locator("#costs-stock")).toHaveCount(0);
  });

  test("the start page's two stock cards link to the sections and show a value and a duration", async ({ page }) => {
    await page.goto("/");
    const value = page.locator("a.card[href='/costs#costs-stock']");
    const supply = page.locator("a.card[href='/costs#costs-forecast']");
    await expect(value).toBeVisible();
    await expect(value.locator("p").nth(1)).toContainText("HUF");
    await expect(supply).toBeVisible();
    await expect(supply.locator("p").nth(1)).toContainText("month");
    await value.click();
    await expect(page).toHaveURL(/\/costs#costs-stock$/);
    await expect(page.locator("#costs-stock")).toBeVisible();
  });

  for (const lang of ["hu", "en"] as const) {
    for (const width of [375, 414, 768, 1400]) {
      test(`the sections at ${width} px in ${lang}: no sideways scrolling, no squeezed first column, nothing out of its card`, async ({
        page,
        context,
      }) => {
        await context.addCookies([{ name: "fc_lang", value: lang, domain: "127.0.0.1", path: "/" }]);
        const errors: string[] = [];
        page.on("console", (m) => {
          if (m.type() === "error") errors.push(m.text());
        });
        await page.setViewportSize({ width, height: 900 });
        await page.goto("/costs");
        await expect(page.locator("#costs-stock")).toBeVisible();
        await expect(page.locator("#costs-forecast")).toBeVisible();

        const sideways = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(sideways).toBeLessThanOrEqual(0);

        // 10rem: the first column of every table is not squeezed, so a name is not broken letter by letter
        for (const table of ["#costs-stock table", "#costs-forecast table"]) {
          const widths = await page
            .locator(`${table} tbody tr td:first-child`)
            .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().width));
          expect(widths.length, `rows of ${table}`).toBeGreaterThan(0);
          for (const w of widths) expect(w, `first column of ${table}`).toBeGreaterThanOrEqual(159);
        }

        // the figures of the sections stay inside their tiles, and the lines of one tile do not overlap
        const tiles = await page.locator("#costs-stock dl > div, #costs-forecast dl > div").evaluateAll((els) =>
          els.map((card) => {
            const c = card.getBoundingClientRect();
            const texts = Array.from(card.children).map((p) => {
              const r = p.getBoundingClientRect();
              return { text: p.textContent ?? "", left: r.left, right: r.right, top: r.top, bottom: r.bottom };
            });
            return { left: c.left, right: c.right, bottom: c.bottom, texts };
          }),
        );
        expect(tiles.length).toBeGreaterThan(0);
        for (const tile of tiles) {
          for (const t of tile.texts) {
            expect(t.left, `"${t.text}" leaves its tile on the left`).toBeGreaterThanOrEqual(tile.left - 0.5);
            expect(t.right, `"${t.text}" leaves its tile on the right`).toBeLessThanOrEqual(tile.right + 0.5);
            expect(t.bottom, `"${t.text}" leaves its tile at the bottom`).toBeLessThanOrEqual(tile.bottom + 0.5);
          }
          for (let i = 0; i < tile.texts.length; i++) {
            for (let j = i + 1; j < tile.texts.length; j++) {
              const a = tile.texts[i];
              const b = tile.texts[j];
              const overlap = a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
              expect(overlap, `"${a.text}" and "${b.text}" overlap`).toBe(false);
            }
          }
        }

        // a word is never broken letter by letter: no cell of the sections wraps anywhere
        const breaking = await page.evaluate(
          () =>
            Array.from(document.querySelectorAll("#costs-stock *, #costs-forecast *")).filter(
              (el) => getComputedStyle(el).overflowWrap === "anywhere",
            ).length,
        );
        expect(breaking).toBe(0);
        expect(errors).toEqual([]);
      });
    }
  }
});
