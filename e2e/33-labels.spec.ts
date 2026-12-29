import { expect, test, type Page } from "@playwright/test";
import { createProfile } from "./helpers";

// Journey 32: labels, at phone width. A place with a spool gets its label; on paper only the label is left; the page the label
// opens leads to the spool, where a drying is recorded. Then the choices of the label page, each read back from the PDF: the
// copies, a typed roll size, an A4 sheet with a start position and the test sheet. The journey uses its own names.

const PLACE = "Label Shelf With A Deliberately Long Name For The Sticker";

const dialog = (page: Page) => page.getByRole("dialog");
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** What the browser would print: the number of pages and the size of the paper in whole millimetres, read from the PDF. */
const printed = async (page: Page) => {
  // no emulated media: the PDF is made with the print rules
  await page.emulateMedia({ media: null });
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString("latin1");
  const box = /\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)/.exec(pdf)!;
  const mm = (points: string) => Math.round((Number(points) * 25.4) / 72);
  return { pages: pdf.match(/\/Type\s*\/Page\b/g)?.length ?? 0, width: mm(box[1]!), height: mm(box[2]!) };
};
const ONE_LABEL = { pages: 1, width: 62, height: 29 };

test.use({ viewport: { width: 360, height: 800 } });

test("a place label is printed alone, and its page leads to a spool that is dried there", async ({ page }) => {
  await page.goto("/locations");
  await page.getByRole("button", { name: /^\+ (First place|New top-level place)$/ }).click();
  await dialog(page).locator('input[name="name"]').fill(PLACE);
  await dialog(page).getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("status")).toHaveText(`Created: ${PLACE}`);

  await createProfile(page, { manufacturer: "Acme Testfil", product: "Journey Label PLA", netWeight: "1000" });
  await page.getByText("Add spool without a purchase").click();
  const spool = page.locator("form").filter({ has: page.getByRole("button", { name: "Add spool" }) });
  await spool.getByRole("button", { name: /^Location/ }).click();
  await spool.getByRole("combobox", { name: "Search the places" }).fill(PLACE);
  await spool.getByRole("combobox", { name: "Search the places" }).press("Enter");
  await spool.getByRole("button", { name: "Add spool" }).click();
  await expect(page.getByText("Spool added")).toBeVisible();

  await page.goto("/locations");
  await page.getByRole("link", { name: PLACE }).first().click();
  await expect(page.getByRole("heading", { level: 2, name: PLACE })).toBeVisible();
  await page.getByRole("link", { name: "Label", exact: true }).click();
  await expect(page).toHaveURL(/\/locations\/labels\?place=\d+/);
  // the preview of a roll: one label at its real size
  const sheet = page.locator(".label-sheet");
  await expect(sheet.getByRole("img", { name: /^QR code: / })).toBeVisible();
  expect(await sideways(page)).toBe(0);
  // nothing runs out of the sticker, however long the name is
  expect(await sheet.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);
  const url = (await page.locator("dd.mono").innerText()).trim();
  expect(url).toMatch(/\/l\/[2-9A-Z]{8}$/);

  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".label-print > .label-out")).toBeVisible();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole("button", { name: /^Print/ })).toBeHidden();
  await expect(page.getByRole("heading", { name: "Labels" })).toBeHidden();
  await expect(page.locator("nav").first()).toBeHidden();
  // one label, one page: nothing of the app around it goes to the paper, not even at the width of a phone
  expect(await printed(page)).toEqual(ONE_LABEL);

  // the code is taken in any case
  const path = new URL(url).pathname;
  await page.goto(`/l/${path.slice("/l/".length).toLowerCase()}`);
  await expect(page.getByRole("heading", { level: 1, name: PLACE })).toBeVisible();
  expect(await sideways(page)).toBe(0);
  await page.locator('a[href^="/s/"]').first().click();
  await expect(page).toHaveURL(/\/s\/FC-\d+$/);
  // the place is named twice on the page: the way back, and where the spool stands
  await expect(page.locator("dd").getByText(PLACE, { exact: true })).toBeVisible();
  await page.getByText("Record a drying", { exact: true }).click();
  // a double tap records one drying, and the same one cannot be sent again
  const record = page.getByRole("button", { name: "Record", exact: true });
  await record.dblclick();
  await expect(page).toHaveURL(/\/s\/FC-\d+\?ok=/);
  await expect(page.getByRole("status")).toBeVisible();
  // the answer is a page with the same values again: opened, it cannot be sent until something is changed
  await page.getByText("Record a drying", { exact: true }).click();
  await expect(record).toBeDisabled();
  expect(await sideways(page)).toBe(0);
  const scanned = page.url();

  await page.getByRole("link", { name: "Label", exact: true }).click();
  await expect(page.locator(".label-sheet")).toBeVisible();
  expect(await printed(page)).toEqual(ONE_LABEL);

  await page.goto(scanned);
  await page.getByRole("link", { name: "The filament page" }).click();
  await page.locator("summary", { hasText: "Record event" }).click();
  await expect(page.locator("ol li").filter({ hasText: "Drying" })).toHaveCount(1);
});

test("copies, a typed roll size, an A4 sheet and the test sheet reach the paper as chosen", async ({ page }) => {
  await page.goto("/locations");
  await page.getByRole("link", { name: PLACE }).first().click();
  await page.getByRole("link", { name: "Label", exact: true }).click();
  const print = page.getByRole("button", { name: /^Print/ });
  await expect(print).toHaveText("Print (1)");
  await page.getByRole("button", { name: `More copies of ${PLACE}` }).click();
  await expect(print).toHaveText("Print (2)");
  expect(await printed(page)).toEqual({ pages: 2, width: 62, height: 29 });

  // the paper follows a typed size
  await page.getByRole("button", { name: "Custom" }).click();
  await page.getByLabel("Width (mm)").fill("40");
  await page.getByLabel("Height (mm)").fill("30");
  expect(await printed(page)).toEqual({ pages: 2, width: 40, height: 30 });
  expect(await sideways(page)).toBe(0);
  // the print dialog of a headless browser is nothing to wait for: the page stays as it was sent to it
  await page.evaluate(() => {
    window.print = () => {};
  });
  await page.getByRole("button", { name: "Test sheet" }).click();
  expect(await printed(page)).toEqual({ pages: 1, width: 40, height: 30 });

  await page.getByRole("button", { name: "A4 sheet" }).click();
  await print.click();
  expect(await printed(page)).toEqual({ pages: 1, width: 210, height: 297 });
  expect(await sideways(page)).toBe(0);
  // started at the last of the 21 places, the second copy goes to a second sheet, and no blank page follows it
  await page.getByRole("button", { name: "Start at label 21" }).click();
  expect(await printed(page)).toEqual({ pages: 2, width: 210, height: 297 });
  await page.getByRole("button", { name: "Test sheet" }).click();
  expect(await printed(page)).toEqual({ pages: 1, width: 210, height: 297 });
});
