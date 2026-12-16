import { expect, test } from "@playwright/test";
import { createProfile, field } from "./helpers";

// Journey 21: the suggestions of the filament form (issue #86). The text fields offer the values the user's own filaments hold
// in a browser drop-down. The journey makes a filament with a maker of its own, finds that maker in the drop-down of the new
// form, types a different maker, and checks that the typed value is what is saved and what the edit form shows.

const MAKER = "Suggest Maker E2E 21";
const TYPED = "Typed Maker 21";

test.describe.serial("filament suggestions", () => {
  // the journeys read English labels; a fresh database shows the language picker first, which this journey answers with English
  test.beforeEach(async ({ context, page }) => {
    await context.addCookies([{ name: "fc_lang", value: "en", domain: "127.0.0.1", path: "/" }]);
    await page.goto("/");
    const english = page.getByRole("button", { name: /^English/ });
    if (await english.isVisible().catch(() => false)) await english.click();
  });

  test("a filament with a maker of its own", async ({ page }) => {
    const id = await createProfile(page, { manufacturer: MAKER, product: "Suggest Product E2E 21", family: "PLA" });
    expect(id).toBeGreaterThan(0);
  });

  test("the new form offers that maker once in the manufacturer drop-down", async ({ page }) => {
    await page.goto("/filaments/new");
    await expect(page.locator(`datalist#sug-manufacturer option[value="${MAKER}"]`)).toHaveCount(1);
    await expect(field(page, "manufacturer")).toHaveAttribute("list", "sug-manufacturer");
    // a text field that is not flagged has no drop-down
    await expect(field(page, "productName")).not.toHaveAttribute("list", /.*/);
  });

  test("a typed maker that is not in the list is saved as typed, and the edit form shows it", async ({ page }) => {
    await page.goto("/filaments/new");
    await field(page, "manufacturer").fill(TYPED);
    await field(page, "productName").fill("Typed Product 21");
    await field(page, "materialFamily").selectOption("PLA");
    await field(page, "diameterMm").fill("1.75");
    await page.getByRole("button", { name: "Create filament" }).click();
    await expect(page).toHaveURL(/\/filaments\/\d+/);
    const id = /\/filaments\/(\d+)/.exec(page.url())?.[1];
    expect(id).toBeTruthy();

    await page.goto(`/filaments/${id}/edit`);
    await expect(field(page, "manufacturer")).toHaveValue(TYPED);
    await expect(field(page, "manufacturer")).toHaveAttribute("list", "sug-manufacturer");
  });
});
