import { expect, type Page } from "@playwright/test";

// Shared steps of the journeys. Every journey creates the data it works on through the real screens, so that it never depends
// on what another journey happened to leave behind.

/** A profile field by its form name. The label alone is not enough: every field has a second control, the data-origin
 * selector, whose accessible name starts with the same label. */
export const field = (page: Page, key: string) => page.locator(`[name="f.${key}"]`);

/** Creates a profile through the form and returns its id (read from the address of the page it opens). */
export async function createProfile(
  page: Page,
  p: { manufacturer: string; product: string; family?: string; color?: string; diameter?: string; netWeight?: string },
): Promise<number> {
  await page.goto("/filaments/new");
  await field(page, "manufacturer").fill(p.manufacturer);
  await field(page, "productName").fill(p.product);
  await field(page, "materialFamily").selectOption(p.family ?? "PLA");
  if (p.color) await field(page, "colorName").fill(p.color);
  if (p.netWeight) await field(page, "netWeightG").fill(p.netWeight);
  await field(page, "diameterMm").fill(p.diameter ?? "1.75");
  await page.getByRole("button", { name: "Create filament" }).click();
  await expect(page).toHaveURL(/\/filaments\/\d+/);
  const m = /\/filaments\/(\d+)/.exec(page.url());
  if (!m) throw new Error(`no profile id in ${page.url()}`);
  return Number(m[1]);
}
