import { expect, test, type Page } from "@playwright/test";

// Journey 2: a new filament profile. The form refuses what is incomplete or out of range, keeps what was typed, and a valid
// save shows up on the profile page, in the catalog and in the search. The journey creates its own profile (the one
// below) and does not depend on the demo data of the first journey beyond the catalog being non-empty.

const MANUFACTURER = "Acme Testfil";
const PRODUCT = "Journey Marble PLA";
const COLOR = "Marble grey";

// A profile field by its form name. The label alone is not enough: every field has a second control, the data-origin
// selector, whose accessible name starts with the same label.
const field = (page: Page, key: string) => page.locator(`[name="f.${key}"]`);

test.describe.serial("new profile", () => {
  test("an empty form is stopped by the browser: nothing is saved and the page stays", async ({ page }) => {
    await page.goto("/filaments/new");
    await page.getByRole("button", { name: "Create filament" }).click();

    await expect(page).toHaveURL(/\/filaments\/new$/);
    // (the framework keeps an empty alert region of its own, so the error box is found by its text)
    await expect(page.getByText("Could not save:")).toHaveCount(0);
    // the first required field is the one the browser points at
    await expect(field(page, "manufacturer")).toBeFocused();
  });

  test("a value out of range is refused by the server, with the message, and what was typed is kept", async ({ page }) => {
    await page.goto("/filaments/new");
    await field(page, "manufacturer").fill(MANUFACTURER);
    await field(page, "productName").fill(PRODUCT);
    await field(page, "materialFamily").selectOption("PLA");
    await field(page, "diameterMm").fill("9");

    await page.getByRole("button", { name: "Create filament" }).click();

    const alert = page.getByRole("alert").filter({ hasText: "Could not save:" });
    await expect(alert).toContainText("Could not save:");
    await expect(alert).toContainText("at most 3.5");
    await expect(page).toHaveURL(/\/filaments\/new$/);
    await expect(field(page, "manufacturer")).toHaveValue(MANUFACTURER);
    await expect(field(page, "productName")).toHaveValue(PRODUCT);
  });

  test("a valid profile is saved and its page opens with the saved notice", async ({ page }) => {
    await page.goto("/filaments/new");
    await field(page, "manufacturer").fill(MANUFACTURER);
    await field(page, "productName").fill(PRODUCT);
    await field(page, "materialFamily").selectOption("PLA");
    await field(page, "colorName").fill(COLOR);
    await field(page, "diameterMm").fill("1.75");

    await page.getByRole("button", { name: "Create filament" }).click();

    await expect(page).toHaveURL(/\/filaments\/\d+\?ok=/);
    await expect(page.getByRole("heading", { level: 1, name: PRODUCT })).toBeVisible();
    await expect(page.getByRole("status")).toContainText("Saved");
  });

  test("the new profile is in the catalog and the search finds it, and only it", async ({ page }) => {
    await page.goto("/catalog?view=table");
    await expect(page.locator("table.tbl tbody")).toContainText(PRODUCT);

    // the search matches word fragments; the demo profiles must not match this one
    await page.goto("/catalog?view=table&q=marble");
    const rows = page.locator("table.tbl tbody tr");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText(PRODUCT);
    await expect(rows.first()).toContainText(MANUFACTURER);
  });

  test("a search with no match says so instead of listing everything", async ({ page }) => {
    await page.goto("/catalog?view=table&q=zzzz-no-such-filament");
    await expect(page.getByText("No results")).toBeVisible();
    await expect(page.locator("table.tbl")).toHaveCount(0);
  });
});
