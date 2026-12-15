import { expect, test, type Page } from "@playwright/test";
import { createProfile } from "./helpers";

// Journey 14: the recalculation of a print's stored cost at today's prices (issue #39, slice 3). The journey buys one spool at a unit
// price, logs a print on it, and edits the purchase price: the stored cost stays. Then the print is recalculated: the review shows the
// old and the new cost, the approval writes the new one, and a second review says there is nothing to change. The last check reads the
// print page in Hungarian, with no console errors. The actions run in English, as the other journeys do.

const SELLER = "Journey Recalc Shop";
const PRINT = "Recalc print";
let profileId = 0;
let printHref = "";

const card = (page: Page) => page.locator("article").filter({ hasText: SELLER });
const costLine = (page: Page) =>
  page
    .locator("p")
    .filter({ hasText: /Material cost|Anyagköltség/ })
    .first();

/** Opens the print page of the journey's print from the print list, and remembers its address. */
async function openPrint(page: Page): Promise<void> {
  await page.goto("/prints");
  await page.locator("table tbody tr").filter({ hasText: PRINT }).getByRole("link", { name: PRINT }).click();
  await expect(page).toHaveURL(/\/prints\/\d+(\?.*)?$/);
  printHref = new URL(page.url()).pathname;
}

test.describe.serial("print recalculation", () => {
  test("a spool bought at a unit price, and a print on it", async ({ page }) => {
    profileId = await createProfile(page, { manufacturer: "Acme Testfil", product: "Journey Recalc PLA", netWeight: "1000" });
    await page.goto("/purchases/new");
    await page.getByLabel("Seller / shop").fill(SELLER);
    await page.getByLabel("Filament (material profile)").first().selectOption({ label: "Acme Testfil · Journey Recalc PLA · 1000 g" });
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
    await openPrint(page);
    await expect(costLine(page)).toContainText("100");
  });

  test("editing the purchase price leaves the stored cost; the recalculation review shows the new price and writes it on approval", async ({
    page,
  }) => {
    await page.goto("/purchases");
    await card(page).getByRole("link", { name: "Edit" }).click();
    await page.getByLabel("Unit price").first().fill("2000");
    await page.getByRole("button", { name: "Continue to the summary" }).click();
    await page.getByRole("button", { name: "Approve and save" }).click();
    await expect(page).toHaveURL(/\/purchases\?ok=/);

    await openPrint(page);
    await expect(costLine(page)).toContainText("100");
    await expect(costLine(page)).not.toContainText("200");

    await page.getByRole("link", { name: "Recalculate from today's prices" }).click();
    await expect(page).toHaveURL(new RegExp(`${printHref}/recalc$`));
    await expect(page.getByTestId("recalc-table")).toContainText("Changes");
    await expect(page.getByTestId("recalc-table")).toContainText("200");

    await page.getByRole("button", { name: "Approve and recalculate" }).click();
    await expect(page).toHaveURL(/\/prints\/\d+\?ok=/);
    await expect(costLine(page)).toContainText("200");
  });

  test("a second review finds nothing to change and offers no approval", async ({ page }) => {
    await page.goto(`${printHref}/recalc`);
    await expect(page.getByText("Nothing to change: the cost already matches today's price.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Approve and recalculate" })).toHaveCount(0);
  });

  test("the print page and the review in Hungarian show the same cost, with no console errors", async ({ page, context }) => {
    await context.addCookies([{ name: "fc_lang", value: "hu", domain: "127.0.0.1", path: "/" }]);
    const errors: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });

    await openPrint(page);
    await expect(costLine(page)).toContainText("Anyagköltség (rögzítéskor)");
    await expect(costLine(page)).not.toContainText("ismeretlen");
    await expect(page.getByRole("link", { name: "Újraszámolás a mai árakból" })).toBeVisible();
    // the digits match the English page: the same stored amount
    expect((await costLine(page).textContent())?.replace(/\D/g, "")).toContain("200");

    await page.goto(`${printHref}/recalc`);
    await expect(page.getByText("Nincs mit változtatni, a költség már a mai árral egyezik.")).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("the review table in Hungarian at 375 px: no cell overflows or overlaps its neighbour, and the page does not scroll sideways", async ({
    page,
    context,
  }) => {
    await context.addCookies([{ name: "fc_lang", value: "hu", domain: "127.0.0.1", path: "/" }]);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(`${printHref}/recalc`);
    const table = page.getByTestId("recalc-table");
    await expect(table).toBeVisible();

    // every cell of every row: its text fits its box, and no two cells of one row share any area
    const problems = await table.evaluate((root) => {
      const out: string[] = [];
      const rootBox = root.getBoundingClientRect();
      for (const row of Array.from(root.children)) {
        const cells = Array.from(row.children);
        const boxes = cells.map((c) => c.getBoundingClientRect());
        cells.forEach((c, i) => {
          const el = c as HTMLElement;
          if (el.scrollWidth > el.clientWidth + 1) out.push(`overflow: ${el.textContent?.trim()}`);
          if (boxes[i].right > rootBox.right + 1) out.push(`outside the table: ${el.textContent?.trim()}`);
          for (let j = i + 1; j < boxes.length; j++) {
            const a = boxes[i];
            const b = boxes[j];
            const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
            const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            if (overlapX > 0.5 && overlapY > 0.5) out.push(`overlap: ${el.textContent?.trim()} / ${cells[j].textContent?.trim()}`);
          }
        });
      }
      return out;
    });
    expect(problems).toEqual([]);

    const sideways = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(sideways).toBeLessThanOrEqual(0);
  });

  test("the total row on a desktop screen: its Before and After sums sit under the Before and After headers", async ({ page, context }) => {
    await context.addCookies([{ name: "fc_lang", value: "hu", domain: "127.0.0.1", path: "/" }]);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${printHref}/recalc`);
    const table = page.getByTestId("recalc-table");
    await expect(table).toBeVisible();

    // the header row is the first child of the table, the total row the last; their Before and After cells share a left edge
    const lefts = await table.evaluate((root) => {
      const header = root.children[0];
      const total = root.children[root.children.length - 1];
      const at = (row: Element, i: number) => row.children[i].getBoundingClientRect().left;
      return {
        headerBefore: at(header, 3),
        headerAfter: at(header, 4),
        totalBefore: at(total, 1),
        totalAfter: at(total, 2),
        totalCells: total.children.length,
      };
    });
    expect(lefts.totalCells).toBe(3);
    expect(Math.abs(lefts.totalBefore - lefts.headerBefore)).toBeLessThanOrEqual(1);
    expect(Math.abs(lefts.totalAfter - lefts.headerAfter)).toBeLessThanOrEqual(1);
  });
});
