import { expect, test, type Page } from "@playwright/test";
import { createProfile } from "./helpers";

// Journey 27: the open spools on the dashboard show where a spool is. A spool with a long place that is only text (not in the places
// tree) is opened by a use. At 390 px wide the tile fits the screen, the page does not scroll sideways, and a click on the place line
// opens the spool, not the place. The place link itself is checked by the unit tests of the place line.

const LONG = "Hobbiszoba / Fém állvány / 1. polc / Szárazdoboz A / Belső rekesz tizenkettő / Legbelső elem nagyon hosszú neve itt van";

const usedForm = (page: Page) => page.locator("details").filter({ has: page.getByLabel(/Log filament used/) });

// the REST card: the switch and the token (the places are in the database by now, and the spool form then has only the picker, which
// cannot take a place that is only text, so the spool is made through the REST endpoint)
const card = (page: Page) => page.locator("section").filter({ has: page.locator("#settings-rest-enabled") });
const restForm = (page: Page) =>
  card(page)
    .locator("form")
    .filter({ has: page.locator("#settings-rest-enabled") });

test.describe.serial("dashboard places", () => {
  let profileId = 0;

  test("a spool with a long place is opened, and on the dashboard at 390 px it fits, does not scroll sideways, and its place line opens it", async ({
    page,
    request,
  }) => {
    profileId = await createProfile(page, { manufacturer: "Acme Testfil", product: "Journey Place PLA", family: "PLA" });

    await page.goto("/settings");
    await card(page).getByLabel("Token name").fill("e2e-long-place-agent");
    await card(page).getByRole("button", { name: "Create token" }).click();
    const token = await page.getByTestId("mcp-new-token").getByLabel("The new token").inputValue();
    expect(token).toMatch(/^fcm_[A-Za-z0-9_-]{43}$/);
    await card(page).locator("#settings-rest-enabled").check();
    await restForm(page).getByRole("button", { name: "Save", exact: true }).click();
    await expect(restForm(page).getByRole("status")).toHaveText("Saved.");

    const spool = await request.post("/api/v1/spool_add", {
      headers: { authorization: `Bearer ${token}` },
      data: { profile_id: profileId, initial_weight_g: 1000, location: LONG },
    });
    expect(spool.status()).toBe(200);

    // the REST switch goes back off at once: the token has done its work
    await page.goto("/settings");
    await card(page).locator("#settings-rest-enabled").uncheck();
    await restForm(page).getByRole("button", { name: "Save", exact: true }).click();
    await expect(restForm(page).getByRole("status")).toHaveText("Saved.");

    await page.goto(`/filaments/${profileId}`);

    await page.getByLabel(/Log filament used/).click();
    const form = usedForm(page);
    await form.getByLabel("Name (the item)").fill("Place test print");
    await form.getByLabel("Used (g)").fill("150");
    await form.getByRole("button", { name: "Log it" }).click();
    await expect(page.getByRole("status")).toContainText("Event recorded");

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Open spools" })).toBeVisible();

    const tile = page.locator("div.group").filter({ hasText: "Journey Place PLA" }).first();
    await expect(tile).toContainText("not in the tree");
    await expect(tile.locator(`[title="${LONG}"]`)).toHaveCount(1);
    await expect(tile.getByRole("link")).toHaveCount(1);

    const box = await tile.boundingBox();
    expect(box?.width ?? 0).toBeLessThanOrEqual(390);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    // the place line is not a link here (not in the tree): the point on it belongs to the filament link that covers the tile
    const place = tile.getByText(LONG);
    await place.scrollIntoViewIfNeeded();
    const placeBox = await place.boundingBox();
    expect(placeBox).not.toBeNull();
    const x = (placeBox?.x ?? 0) + (placeBox?.width ?? 0) / 2;
    const y = (placeBox?.y ?? 0) + (placeBox?.height ?? 0) / 2;
    const target = await page.evaluate(
      ([px, py]) => (document.elementFromPoint(px, py) as HTMLElement | null)?.closest("a")?.getAttribute("href") ?? null,
      [x, y],
    );
    expect(target).toBe(`/filaments/${profileId}#keszlet`);
    await page.mouse.click(x, y);
    await expect(page).toHaveURL(new RegExp(`/filaments/${profileId}#keszlet`));
  });
});
