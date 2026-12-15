import { expect, test, type Page } from "@playwright/test";
import { createProfile } from "./helpers";

// Journey 13: the stored print cost (issue #39). The journey buys one spool at a unit price, logs a print on it and reads the cost
// on the print page. Then the purchase price is edited: the print keeps its cost. The last check reads the print page in Hungarian,
// with the same cost and no console errors. The actions run in English, as the other journeys do.

const SELLER = "Journey Cost Shop";
const PRINT = "Cost print";
let profileId = 0;
let costBefore = "";

const card = (page: Page) => page.locator("article").filter({ hasText: SELLER });
const costLine = (page: Page) =>
  page
    .locator("p")
    .filter({ hasText: /Material cost|Anyagköltség/ })
    .first();

/** Opens the print page of the journey's print from the print list. */
async function openPrint(page: Page): Promise<void> {
  await page.goto("/prints");
  await page.locator("table tbody tr").filter({ hasText: PRINT }).getByRole("link", { name: PRINT }).click();
  await expect(page).toHaveURL(/\/prints\/\d+$/);
}

test.describe.serial("print cost", () => {
  test("a spool bought at a unit price", async ({ page }) => {
    // the net weight is the spool's initial weight: without it the print has no cost to show
    profileId = await createProfile(page, { manufacturer: "Acme Testfil", product: "Journey Cost PLA", netWeight: "1000" });
    await page.goto("/purchases/new");
    await page.getByLabel("Seller / shop").fill(SELLER);
    await page.getByLabel("Filament (material profile)").first().selectOption({ label: "Acme Testfil · Journey Cost PLA · 1000 g" });
    await page.getByLabel("Qty").first().fill("1");
    await page.getByLabel("Unit price").first().fill("1000");
    await page.getByRole("button", { name: "Record purchase" }).click();
    await expect(page).toHaveURL(/\/purchases\?ok=/);
  });

  test("a print on that spool shows its cost, known and not unknown", async ({ page }) => {
    await page.goto(`/filaments/${profileId}`);
    await page.getByLabel(/Log filament used/).click();
    const form = page.locator("details").filter({ has: page.getByLabel(/Log filament used/) });
    await form.getByLabel("Name (the item)").fill(PRINT);
    await form.getByLabel("Used (g)").fill("100");
    await form.getByRole("button", { name: "Log it" }).click();
    await expect(page.getByRole("status")).toContainText("Event recorded");

    await openPrint(page);
    await expect(costLine(page)).not.toContainText("unknown");
    costBefore = (await costLine(page).textContent()) ?? "";
    expect(costBefore.replace(/\D/g, "")).not.toBe("");
  });

  test("editing the purchase price leaves the print's cost unchanged", async ({ page }) => {
    await page.goto("/purchases");
    await card(page).getByRole("link", { name: "Edit" }).click();
    await page.getByLabel("Unit price").first().fill("2000");
    await page.getByRole("button", { name: "Continue to the summary" }).click();
    await page.getByRole("button", { name: "Approve and save" }).click();
    await expect(page).toHaveURL(/\/purchases\?ok=/);

    await openPrint(page);
    await expect(costLine(page)).toHaveText(costBefore);
  });

  test("the print page in Hungarian shows the same cost, with no console errors", async ({ page, context }) => {
    await context.addCookies([{ name: "fc_lang", value: "hu", domain: "127.0.0.1", path: "/" }]);
    const errors: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });

    await openPrint(page);
    const line = costLine(page);
    await expect(line).toContainText("Anyagköltség (rögzítéskor)");
    await expect(line).not.toContainText("ismeretlen");
    // the digits are the same amount in both languages; only the currency and the grouping of the figures differ
    expect((await line.textContent())?.replace(/\D/g, "")).toBe(costBefore.replace(/\D/g, ""));
    expect(errors).toEqual([]);
  });
});
