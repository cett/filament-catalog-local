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
    await expect(page.getByText("Changes", { exact: true })).toBeVisible();
    await expect(page.getByText("200").first()).toBeVisible();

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
});
