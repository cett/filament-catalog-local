import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

// The sidebar shows the version of package.json at its foot, in both languages, inside the sidebar and without sideways scrolling.

const version = (JSON.parse(readFileSync(path.resolve(process.cwd(), "package.json"), "utf8")) as { version: string }).version;

for (const lang of ["hu", "en"] as const) {
  test(`the sidebar shows v${version} at its foot at 1400 px in ${lang}, inside the sidebar`, async ({ page, context }) => {
    await context.addCookies([{ name: "fc_lang", value: lang, domain: "127.0.0.1", path: "/" }]);
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.goto("/");

    const label = lang === "hu" ? `Verzió ${version}` : `Version ${version}`;
    const line = page.locator(`aside p[title="${label}"]`);
    await expect(line).toBeVisible();
    await expect(line.locator("span[aria-hidden='true']")).toHaveText(`v${version}`);

    const sidebar = await page.locator("aside").boundingBox();
    const text = await line.boundingBox();
    expect(sidebar).not.toBeNull();
    expect(text).not.toBeNull();
    expect(text!.x + text!.width).toBeLessThanOrEqual(sidebar!.x + sidebar!.width);

    const scrolls = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(scrolls).toBe(false);
  });
}
