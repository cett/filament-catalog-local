import { expect, test, type Page } from "@playwright/test";

// Journey 33: the purchases table of a filament page at phone width. A purchase row is wider than a 360 or a 390 px screen: the page
// must not scroll sideways, the section stays inside the screen, and the table scrolls inside its own box. The journey runs after
// the first-start journey, which loads the demo data.

async function openDemoFilament(page: Page) {
  await page.goto("/catalog");
  await page.getByText("DEMO PLA Basic").first().click();
  await expect(page).toHaveURL(/\/filaments\/\d+/);
}

const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const width of [360, 390]) {
  test.describe(`the purchases table at ${width} px`, () => {
    test.use({ viewport: { width, height: 740 } });

    test("the page does not scroll sideways, and the section stays on the screen", async ({ page }) => {
      await openDemoFilament(page);
      const section = page.locator("#vasarlasok");
      await expect(section.locator("table")).toBeVisible();
      expect(await sideways(page)).toBe(0);
      const box = await section.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width + 0.5);
    });
  });
}
