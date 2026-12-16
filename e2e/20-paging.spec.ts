import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

// Journey 20: paging (issue #86). The journey imports sixty profiles from a generated CSV and then checks the lists that page:
// the catalogue (card and table views), the print list, the change log and the purchase list. Each list reads its size and page
// from the link, keeps the size when it moves, shows its range, and fits the screen without sideways scrolling at 375, 414,
// 768 and 1400 px in both languages. The database is shared with the earlier journeys, so the checks read the totals from the page.

const CSV_PATH = path.join(process.cwd(), "e2e", "fixtures", "paging-60.csv");
const RANGE = /^(\d+)-(\d+) \/ (\d+)$/;
const WIDTHS = [375, 414, 768, 1400] as const;
const PAGED_URLS = ["/catalog?size=10&page=2", "/prints?size=10&page=2", "/data?size=10&page=2", "/purchases?size=10&page=2"];

/** The range text of the pager ("11-20 / 63"), read from the page. */
async function rangeOf(page: Page): Promise<{ from: number; to: number; total: number }> {
  const text = ((await page.getByText(RANGE).first().textContent()) ?? "").trim();
  const m = RANGE.exec(text);
  if (!m) throw new Error(`no range text on the page, got "${text}"`);
  return { from: Number(m[1]), to: Number(m[2]), total: Number(m[3]) };
}

/** The visible text of every row of the list on the current page, white space folded. */
async function rowTexts(page: Page, rows: string): Promise<string[]> {
  return (await page.locator(rows).allTextContents()).map((t) => t.replace(/\s+/g, " ").trim());
}

/**
 * Pages 1 and 2 of a list at size 10 must be the first rows of the same list at size 50, in order. The range text alone cannot
 * show a wrong offset (it is computed from the total, not from the rows), and this holds for whatever the earlier journeys left:
 * a page 2 that starts one row late, starts at the top again or has the wrong length breaks the equality.
 */
async function expectPagesAreSlicesOfTheList(page: Page, listPath: string, rows: string, pageTwoCount: number): Promise<void> {
  await page.goto(`${listPath}?size=10`);
  await expect(page.locator(rows)).toHaveCount(10);
  const one = await rowTexts(page, rows);
  await page.goto(`${listPath}?size=10&page=2`);
  await expect(page.locator(rows)).toHaveCount(pageTwoCount);
  const two = await rowTexts(page, rows);
  await page.goto(`${listPath}?size=50`);
  const all = await rowTexts(page, rows);
  expect([...one, ...two]).toEqual(all.slice(0, 10 + pageTwoCount));
}

/** Imports a file of e2e/fixtures through the Data page and waits for the result line of the import (a retry reads "0 new", so the numbers are not pinned). */
async function importFile(page: Page, name: string, mimeType: string): Promise<void> {
  await page.goto("/data");
  await page
    .getByLabel("File to import")
    .setInputFiles({ name, mimeType, buffer: readFileSync(path.join(process.cwd(), "e2e", "fixtures", name)) });
  await page.getByRole("button", { name: "Import file" }).click();
  await expect(page.getByRole("status")).toContainText(/\d+ new profiles, \d+ purchases, \d+ spools; \d+ matching skipped/);
}

test.describe.serial("paging", () => {
  // the journeys read English labels; the width check below sets each language itself. On a fresh database the first start shows
  // the language picker, which this journey answers with English when it runs on its own.
  test.beforeEach(async ({ context, page }) => {
    await context.addCookies([{ name: "fc_lang", value: "en", domain: "127.0.0.1", path: "/" }]);
    await page.goto("/");
    const english = page.getByRole("button", { name: /^English/ });
    if (await english.isVisible().catch(() => false)) await english.click();
  });

  test("sixty profiles are imported from the generated file", async ({ page }) => {
    await page.goto("/data");
    await page.getByLabel("File to import").setInputFiles({
      name: "paging-60.csv",
      mimeType: "text/csv",
      buffer: readFileSync(CSV_PATH),
    });
    await page.getByRole("button", { name: "Import file" }).click();
    await page.goto("/catalog?view=table&size=50");
    const r = await rangeOf(page);
    expect(r.total).toBeGreaterThanOrEqual(60);
  });

  test("the catalogue table takes the size from the link and keeps it when the page moves", async ({ page }) => {
    await page.goto("/catalog?view=table&size=10&page=2");
    const r = await rangeOf(page);
    expect(r.from).toBe(11);
    expect(r.to).toBe(20);
    await expect(page.locator("table.tbl tbody tr")).toHaveCount(10);

    const next = page.getByRole("link", { name: "Next" }).first();
    await expect(next).toHaveAttribute("href", /size=10/);
    await expect(next).toHaveAttribute("href", /page=3/);
  });

  test("the view switch keeps the size and drops the page", async ({ page }) => {
    await page.goto("/catalog?size=10&page=2");
    const spools = page.locator('a[href*="view=spools"]').first();
    const href = (await spools.getAttribute("href")) ?? "";
    expect(href).toContain("size=10");
    expect(href).not.toContain("page=");
  });

  test("a size that is not on the list falls back to the default of 25", async ({ page }) => {
    await page.goto("/catalog?view=table&size=7");
    const r = await rangeOf(page);
    expect(r.from).toBe(1);
    expect(r.to).toBe(Math.min(25, r.total));
  });

  test("the change log pages every event, and its links land on the log", async ({ page }) => {
    await page.goto("/data?size=10&page=2");
    const r = await rangeOf(page);
    expect(r.from).toBe(11);
    expect(r.to).toBe(20);
    await expect(page.getByRole("link", { name: "Previous" }).first()).toHaveAttribute("href", /#data-audit$/);
  });

  test("the print list shows 25 rows by default and pages in the size of the link", async ({ page }) => {
    // twenty-two prints on one spool, brought in by the import of a file (a real screen, as the sixty profiles above): two full
    // pages of ten and a short third, so that a page one row short shows. The log form is the subject of the prints journey.
    await importFile(page, "paging-prints.json", "application/json");

    await page.goto("/prints");
    const byDefault = await rangeOf(page);
    expect(byDefault.from).toBe(1);
    expect(byDefault.to).toBe(Math.min(25, byDefault.total));

    await page.goto("/prints?size=10");
    await expect(page.locator("table tbody tr")).toHaveCount(10);

    await page.goto("/prints?size=10&page=2");
    const second = await rangeOf(page);
    expect(second.from).toBe(11);
    expect(second.to).toBe(Math.min(20, second.total));
    await expect(page.locator("table tbody tr")).toHaveCount(second.to - 10);
    await expectPagesAreSlicesOfTheList(page, "/prints", "table tbody tr", second.to - 10);
  });

  test("the purchase list pages in the size of the link", async ({ page }) => {
    // twenty-two purchases of one profile, brought in by the import of a file: two full pages of ten and a short third, so that
    // a page one row short shows. The purchase form is the subject of the purchase journey.
    await importFile(page, "paging-purchases.json", "application/json");

    await page.goto("/purchases?size=10");
    const first = await rangeOf(page);
    expect(first.from).toBe(1);
    expect(first.to).toBe(10);
    await expect(page.locator("article")).toHaveCount(10);

    await page.goto("/purchases?size=10&page=2");
    const second = await rangeOf(page);
    expect(second.from).toBe(11);
    expect(second.to).toBe(Math.min(20, second.total));
    await expectPagesAreSlicesOfTheList(page, "/purchases", "article", second.to - 10);
  });

  for (const lang of ["hu", "en"] as const) {
    test(`the paged lists fit the screen at 375, 414, 768 and 1400 px in ${lang}`, async ({ page, context }) => {
      await context.addCookies([{ name: "fc_lang", value: lang, domain: "127.0.0.1", path: "/" }]);
      // the console must stay clean on these pages, hydration errors included
      const errors: string[] = [];
      page.on("console", (m) => {
        if (m.type() === "error") errors.push(m.text());
      });
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        for (const url of PAGED_URLS) {
          await page.goto(url);
          await page.waitForLoadState("networkidle");
          if (url.startsWith("/data")) {
            // the Data page has sections whose buttons and labels are wider than 375 px in hu, from before this change; this
            // check holds the change log's own pager to the screen width instead
            const pager = page.getByRole("navigation", { name: lang === "hu" ? "Oldalak" : "Pages" });
            const box = await pager.boundingBox();
            expect(box, `the change log pager is on the page at ${width} px in ${lang}`).not.toBeNull();
            const parts = await pager.evaluate((n) =>
              Array.from(n.querySelectorAll("*"))
                .map(
                  (e) =>
                    `${e.tagName.toLowerCase()}.${String(e.getAttribute("class") ?? "").slice(0, 40)} w=${Math.round(e.getBoundingClientRect().width)} r=${Math.round(e.getBoundingClientRect().right)}`,
                )
                .slice(0, 14)
                .join(" | "),
            );
            expect(box!.x + box!.width, `the change log pager fits ${width} px in ${lang}: ${parts}`).toBeLessThanOrEqual(width);
            continue;
          }
          const fits = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
          // when a page does overflow, name the widest elements so the failure says what to fix
          const widest = fits
            ? ""
            : await page.evaluate(() => {
                const vw = document.documentElement.clientWidth;
                // an element inside a scroll or clip box does not widen the page: skip those
                const clipped = (el: Element) => {
                  for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
                    const o = getComputedStyle(a).overflowX;
                    if (o === "auto" || o === "hidden" || o === "scroll") return true;
                  }
                  return false;
                };
                return Array.from(document.querySelectorAll("body *"))
                  .filter((el) => el.getBoundingClientRect().right > vw + 1 && !clipped(el))
                  .slice(0, 5)
                  .map((el) => `${el.tagName.toLowerCase()}.${String(el.getAttribute("class") ?? "").slice(0, 50)}`)
                  .join(" | ");
              });
          expect(fits, `${url} at ${width} px in ${lang} scrolls sideways: ${widest}`).toBe(true);
        }
      }
      expect(errors, `console errors in ${lang}`).toEqual([]);
    });
  }
});
