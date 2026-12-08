import { expect, test } from "@playwright/test";

// Journey 1: the first start. An empty app asks for a language, keeps the answer, starts empty, and fills with the demo
// data on request. This journey needs the app untouched, so it is the first one to run (file name order, one worker).

test.describe.serial("first start", () => {
  test("choosing English closes the picker and the app speaks English", async ({ page }) => {
    await page.goto("/");
    const picker = page.getByRole("dialog");
    await expect(picker).toBeVisible();

    await picker.getByRole("button", { name: /English/ }).click();

    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Main navigation" })).toBeVisible();
  });

  test("the choice is kept: a fresh browser without cookies gets no picker and the same language", async ({ browser }) => {
    // a new context has no language cookie, so only the saved setting in the database can answer
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      await page.goto("/");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
    } finally {
      await context.close();
    }
  });

  test("an empty catalog offers to add a purchase or to load the demo data", async ({ page }) => {
    await page.goto("/catalog");
    await expect(page.getByText("There are no filaments in the catalog yet")).toBeVisible();
    await expect(page.getByRole("link", { name: "Add a new purchase" })).toHaveAttribute("href", "/purchases/new");
    await expect(page.getByRole("button", { name: "Load demo data" })).toBeVisible();
  });

  test("loading the demo data fills the catalog with items marked DEMO", async ({ page }) => {
    await page.goto("/catalog");
    await page.getByRole("button", { name: "Load demo data" }).click();

    // the empty-start offer is gone, the demo profiles are listed
    await expect(page.getByRole("button", { name: "Load demo data" })).toHaveCount(0);
    await expect(page.getByText("DEMO PLA Basic").first()).toBeVisible();
    await expect(page.getByText("DEMO PETG").first()).toBeVisible();
  });

  test("the catalog table view lists every demo profile", async ({ page }) => {
    await page.goto("/catalog?view=table");
    const rows = page.locator("table.tbl tbody tr");
    await expect(rows).toHaveCount(7);
    for (const name of ["DEMO PLA Basic", "DEMO PLA Silk", "DEMO PETG", "DEMO ASA", "DEMO PA12-CF", "DEMO TPU 95A", "DEMO PLA Matte"]) {
      await expect(page.locator("table.tbl tbody")).toContainText(name);
    }
  });

  test("the dashboard shows the demo notice once the demo data is loaded", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("Material profiles")).toBeVisible();
    await expect(page.getByText("DEMO", { exact: true }).first()).toBeVisible();
  });
});
