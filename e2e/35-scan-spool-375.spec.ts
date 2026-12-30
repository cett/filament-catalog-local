import { expect, test, type Page } from "@playwright/test";
import { createProfile } from "./helpers";

// Journey 35: a scanned spool at 375 px, through the real forms (nothing is stubbed). The spool goes into a bag from its page;
// the drying form stays open after that move, is off after its own drying, and opens again after a move to another place. Each
// dialog fits the screen and nothing scrolls sideways. The journey uses its own names, made again by each attempt.

test.use({ viewport: { width: 375, height: 800 } });

const dialog = (page: Page) => page.getByRole("dialog");
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const record = (page: Page) => page.getByRole("button", { name: "Record", exact: true });
// the drying form is in a closed box: it is opened by its summary, as a person does
const openDrying = (page: Page) => page.getByText("Record a drying", { exact: true }).click();

test("a scanned spool goes into a bag, is dried, and is moved; the drying form follows its own answer", async ({ page }) => {
  const run = Date.now();
  const shelfA = `Scan Shelf A ${run}`;
  const shelfB = `Scan Shelf B ${run}`;
  const product = `Journey Scan PLA ${run}`;

  // two places, then a spool on the first one
  await page.goto("/locations");
  await page.getByRole("button", { name: /^\+ (First place|New top-level place)$/ }).click();
  await dialog(page).locator('input[name="name"]').fill(shelfA);
  await dialog(page).locator('select[name="kind"]').selectOption("shelf");
  await dialog(page).getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("status")).toHaveText(`Created: ${shelfA}`);
  await page.getByRole("button", { name: /^\+ (First place|New top-level place)$/ }).click();
  await dialog(page).locator('input[name="name"]').fill(shelfB);
  await dialog(page).locator('select[name="kind"]').selectOption("shelf");
  await dialog(page).getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("status")).toHaveText(`Created: ${shelfB}`);

  await createProfile(page, { manufacturer: "Acme Testfil", product, netWeight: "1000" });
  await page.getByText("Add spool without a purchase").click();
  const add = page.locator("form").filter({ has: page.getByRole("button", { name: "Add spool" }) });
  await add.getByRole("button", { name: /^Location/ }).click();
  await add.getByRole("combobox", { name: "Search the places" }).fill(shelfA);
  await add.getByRole("combobox", { name: "Search the places" }).press("Enter");
  await add.getByRole("button", { name: "Add spool" }).click();
  await expect(page.getByText("Spool added")).toBeVisible();

  // the spool's own page, reached as a scan reaches it: the place, then its label, then the label's spool link
  await page.goto("/locations");
  await page.getByRole("link", { name: shelfA }).first().click();
  await page.getByRole("link", { name: "Label", exact: true }).click();
  const url = (await page.locator("dd.mono").innerText()).trim();
  await page.goto(`/l/${new URL(url).pathname.slice("/l/".length).toLowerCase()}`);
  await page.locator('a[href^="/s/"]').first().click();
  await expect(page).toHaveURL(/\/s\/FC-\d+$/);
  const scan = new URL(page.url()).pathname;
  expect(await sideways(page)).toBe(0);

  // into a bag, from the page: the dialog fits, and the answer is this page again
  await page.getByRole("button", { name: "Put it into a bag" }).click();
  await expect(dialog(page)).toBeVisible();
  expect((await dialog(page).boundingBox())!.width).toBeLessThanOrEqual(375);
  expect(await sideways(page)).toBe(0);
  await dialog(page).getByRole("button", { name: "Into the bag" }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText("went into a bag");
  await expect(page).toHaveURL(new RegExp(`${scan}\\?ok=`));
  expect(await sideways(page)).toBe(0);
  // the spool goes out of its bag into a holder of a printer; its page offers the bag back, and the button puts it there
  const printer = `Scan Printer ${run}`;
  await page.goto("/locations");
  await page.getByRole("button", { name: /^\+ (First place|New top-level place)$/ }).click();
  await dialog(page).locator('input[name="name"]').fill(printer);
  await dialog(page).locator('select[name="kind"]').selectOption("printer");
  await dialog(page).getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("status")).toHaveText(`Created: ${printer}`);
  await page.goto("/locations?tab=slots");
  const holders = page.getByRole("region", { name: `External holders: ${printer}` });
  await holders.getByRole("button", { name: /a slot directly under the printer/ }).click();
  const holder = holders.getByRole("article", { name: "External holder 1" });
  await expect(holder).toBeVisible();
  await holder.getByRole("button", { name: "Load", exact: true }).click();
  await dialog(page).getByRole("textbox").fill(product);
  await dialog(page).getByRole("radio").first().check();
  await dialog(page).getByRole("button", { name: "Load", exact: true }).click();
  await expect(dialog(page)).toHaveCount(0);
  expect(await sideways(page)).toBe(0);

  await page.goto(scan);
  await page.getByRole("button", { name: /^Put it back here: / }).click();
  await expect(page).toHaveURL(new RegExp(`${scan}\\?ok=`));
  await expect(page.getByRole("status")).toContainText("moved");
  // back in the bag: the bag is no place to offer it to again
  await expect(page.getByRole("button", { name: /^Put it back here: / })).toHaveCount(0);
  expect(await sideways(page)).toBe(0);

  // a move answered this page: the drying is still open to send
  await openDrying(page);
  await expect(record(page)).toBeEnabled();

  // one drying: sent once, and the same page cannot send it again
  await record(page).click();
  await expect(page).toHaveURL(/\?ok=Event/);
  await openDrying(page);
  await expect(record(page)).toBeDisabled();

  // to another place: the move answers this page, and the drying is open again
  await page.getByRole("button", { name: "Move it elsewhere" }).click();
  await expect(dialog(page)).toBeVisible();
  expect((await dialog(page).boundingBox())!.width).toBeLessThanOrEqual(375);
  await dialog(page)
    .getByRole("button", { name: /^Where do they go/ })
    .click();
  await dialog(page).getByRole("combobox", { name: "Search the places" }).fill(shelfB);
  await dialog(page).getByRole("combobox", { name: "Search the places" }).press("Enter");
  await dialog(page).getByRole("button", { name: "Move", exact: true }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText("moved");
  expect(await sideways(page)).toBe(0);
  await openDrying(page);
  await expect(record(page)).toBeEnabled();
});
