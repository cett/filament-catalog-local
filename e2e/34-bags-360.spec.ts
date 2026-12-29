import { expect, test } from "@playwright/test";

// Journey 34: the pages of the bags and of the Slots tab at 360 px, the narrowest phone the app is checked at. Each page must not
// scroll sideways. The demo data of journey 01 is there; the bag flow itself is in journey 31 (375 px).

test.describe("bags pages at 360 px", () => {
  test.use({ viewport: { width: 360, height: 800 } });

  for (const url of ["/catalog?view=spools", "/locations", "/locations?tab=slots"]) {
    test(`${url} does not scroll sideways`, async ({ page }) => {
      await page.goto(url);
      await expect(page.locator("main, body").first()).toBeVisible();
      const sideways = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(sideways, url).toBeLessThanOrEqual(0);
    });
  }
});
