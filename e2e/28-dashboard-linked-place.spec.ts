import { expect, test, type Page } from "@playwright/test";
import { createProfile } from "./helpers";

// Journey 28 (review of 68/2b, review, and the QA of the third round): a spool whose place is a LINKED slot,
// with a 60-character innermost name that has no space to wrap at, under a long shelf. On the dashboard at 360 and 390 px the tile fits,
// the page does not scroll sideways, the innermost name stays whole inside the tile, the cut parents leave a visible marker before the
// innermost name, and the place line takes the slot colour (the theme's info colour). A real click on the place opens the place. The
// second journey checks that the room beside a short place line opens the spool, not the place. The places are made through the REST
// endpoint (journey 1) and on the places page (journey 2).

const SHELF = "Hosszu polc neve az allvanyon belul nagyon hosszu";
// 60 characters, no space: the longest innermost name a single line must still fit at 360 px
const SLOT = "Legbelso-rekesz-AMS-egyseg-szerszamfiok-tizenketto-nagyon-ho";
const SHORT = "Rovid doboz 28";
const INFO_RGB = "rgb(122, 168, 255)"; // --color-info of the theme (#7aa8ff)

const card = (page: Page) => page.locator("section").filter({ has: page.locator("#settings-rest-enabled") });
const restForm = (page: Page) =>
  card(page)
    .locator("form")
    .filter({ has: page.locator("#settings-rest-enabled") });
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe.serial("dashboard linked place", () => {
  test("a linked slot with a 60-character name fits on the dashboard at 360 and 390 px, shows the marker, takes the slot colour, and does not scroll sideways", async ({
    page,
    request,
  }) => {
    expect(SLOT.length).toBe(60);

    // a token and the REST switch, on the REST card
    await page.goto("/settings");
    await card(page).getByLabel("Token name").fill("e2e-place-agent");
    await card(page).getByRole("button", { name: "Create token" }).click();
    const token = await page.getByTestId("mcp-new-token").getByLabel("The new token").inputValue();
    expect(token).toMatch(/^fcm_[A-Za-z0-9_-]{43}$/);
    const auth = { authorization: `Bearer ${token}` };

    await card(page).locator("#settings-rest-enabled").check();
    await restForm(page).getByRole("button", { name: "Save", exact: true }).click();
    await expect(restForm(page).getByRole("status")).toHaveText("Saved.");

    // the shelf, then the slot under it
    const shelf = await request.post("/api/v1/location_save", { headers: auth, data: { name: SHELF, kind: "rack" } });
    expect(shelf.status()).toBe(200);
    const shelfId = (await shelf.json()).location.id as number;
    const slot = await request.post("/api/v1/location_save", { headers: auth, data: { name: SLOT, kind: "slot", parent_id: shelfId } });
    expect(slot.status()).toBe(200);

    // a spool with no purchase, placed by the place picker: once there are places, the form shows the picker (a button), not a text
    // field, so the slot is chosen in it from the list
    const profileId = await createProfile(page, { manufacturer: "Acme Linkfil", product: "Journey Linked PLA", family: "PLA" });
    await page.getByText("Add spool without a purchase").click();
    const add = page.locator("form").filter({ has: page.getByRole("button", { name: "Add spool" }) });
    await add.getByLabel("Purchased weight (g)").fill("1000");
    const picker = add.getByRole("button", { name: /^Location/ }).first();
    await picker.click();
    await add.getByRole("combobox", { name: "Search the places" }).fill(SLOT);
    await add.getByRole("option", { name: new RegExp(SLOT) }).click();
    await expect(picker).toContainText(`${SHELF} / ${SLOT}`);
    await add.getByRole("button", { name: "Add spool" }).click();
    await expect(page).toHaveURL(new RegExp(`/filaments/${profileId}\\?ok=`));

    // a use of almost all of it: the spool is open (the dashboard lists only open spools), and with 10 g left it is first in the
    // list, which is sorted by the stock, lowest first, and cut at eight tiles
    await page.getByLabel(/Log filament used/).click();
    const used = page.locator("details").filter({ has: page.getByLabel(/Log filament used/) });
    await used.getByLabel("Name (the item)").fill("Linked place print");
    await used.getByLabel("Used (g)").fill("990");
    await used.getByRole("button", { name: "Log it" }).click();
    await expect(page.getByRole("status")).toContainText("Event recorded");

    let place = page.locator("a");
    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto("/");
      await expect(page.getByRole("heading", { name: "Open spools" })).toBeVisible();

      const tile = page.locator("div.group").filter({ hasText: "Journey Linked PLA" }).first();
      place = tile.getByRole("link", { name: SLOT });
      await expect(place).toHaveCount(1);
      await expect(place).toHaveAttribute("href", /\/locations\?id=\d+/);
      await expect(place).toHaveCSS("color", INFO_RGB);

      const tileBox = await tile.boundingBox();
      expect(tileBox?.width ?? 0).toBeLessThanOrEqual(width);
      const name = place.getByText(SLOT, { exact: true });
      const nameBox = await name.boundingBox();
      const placeBox = await place.boundingBox();
      expect(nameBox).not.toBeNull();
      expect(placeBox).not.toBeNull();
      // the whole name is inside the place line, and the place line inside the tile
      expect((nameBox?.x ?? 0) + (nameBox?.width ?? 0)).toBeLessThanOrEqual((placeBox?.x ?? 0) + (placeBox?.width ?? 0) + 1);
      expect((placeBox?.x ?? 0) + (placeBox?.width ?? 0)).toBeLessThanOrEqual((tileBox?.x ?? 0) + (tileBox?.width ?? 0) + 1);

      // the parents are cut, and the marker before the innermost name stays visible
      const marker = place.getByText("…", { exact: true });
      await expect(marker).toBeVisible();
      const markerBox = await marker.boundingBox();
      expect(markerBox?.width ?? 0).toBeGreaterThan(0);
      expect((markerBox?.x ?? 0) + (markerBox?.width ?? 0)).toBeLessThanOrEqual((nameBox?.x ?? 0) + 1);

      expect(await sideways(page)).toBeLessThanOrEqual(0);
    }

    // a real click on the place line opens the place: it lies above the tile's overlay link (z-10 on the link)
    await place.click();
    await expect(page).toHaveURL(/\/locations\?id=\d+/);

    // the REST switch goes back off, so the journeys after this one see the default state
    await page.goto("/settings");
    await card(page).locator("#settings-rest-enabled").uncheck();
    await restForm(page).getByRole("button", { name: "Save", exact: true }).click();
    await expect(restForm(page).getByRole("status")).toHaveText("Saved.");
  });

  test("the room beside a short place line opens the spool, and the short line itself opens the place", async ({ page }) => {
    // a top-level place on the places page, then a spool put into it with the picker
    await page.goto("/locations");
    await page.getByRole("button", { name: /^\+ (First place|New top-level place)$/ }).click();
    await page.getByRole("dialog").locator('input[name="name"]').fill(SHORT);
    await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
    await expect(page.getByRole("status")).toHaveText(`Created: ${SHORT}`);

    const profileId = await createProfile(page, { manufacturer: "Acme Shortfil", product: "Journey Short PLA", family: "PLA" });
    await page.getByText("Add spool without a purchase").click();
    const add = page.locator("form").filter({ has: page.getByRole("button", { name: "Add spool" }) });
    await add.getByLabel("Purchased weight (g)").fill("1000");
    await add
      .getByRole("button", { name: /^Location/ })
      .first()
      .click();
    await add.getByRole("option", { name: new RegExp(SHORT) }).click();
    await add.getByRole("button", { name: "Add spool" }).click();
    await expect(page).toHaveURL(new RegExp(`/filaments/${profileId}\\?ok=`));

    // a use of 995 g: the spool is open, and with 5 g left it is first in the dashboard's list
    await page.getByLabel(/Log filament used/).click();
    const used = page.locator("details").filter({ has: page.getByLabel(/Log filament used/) });
    await used.getByLabel("Name (the item)").fill("Short place print");
    await used.getByLabel("Used (g)").fill("995");
    await used.getByRole("button", { name: "Log it" }).click();
    await expect(page.getByRole("status")).toContainText("Event recorded");

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Open spools" })).toBeVisible();

    const tile = page.locator("div.group").filter({ hasText: "Journey Short PLA" }).first();
    const place = tile.getByRole("link", { name: SHORT });
    await expect(place).toHaveCount(1);
    // the tile is below the fold: the coordinates of the mouse click are measured on the screen, after it scrolls into view
    await place.scrollIntoViewIfNeeded();
    const placeBox = await place.boundingBox();
    const tileBox = await tile.boundingBox();
    expect(placeBox).not.toBeNull();
    expect(tileBox).not.toBeNull();
    const placeRight = (placeBox?.x ?? 0) + (placeBox?.width ?? 0);
    const tileRight = (tileBox?.x ?? 0) + (tileBox?.width ?? 0);
    // the link covers its text only: a free stretch of the row lies beside it
    expect(tileRight - placeRight).toBeGreaterThan(20);

    // a click on that free stretch goes to the spool (the tile's overlay link), not to the place
    await page.mouse.click((placeRight + tileRight) / 2, (placeBox?.y ?? 0) + (placeBox?.height ?? 0) / 2);
    await expect(page).toHaveURL(new RegExp(`/filaments/${profileId}#keszlet`));

    // and the short line itself opens the place
    await page.goto("/");
    await page.locator("div.group").filter({ hasText: "Journey Short PLA" }).first().getByRole("link", { name: SHORT }).click();
    await expect(page).toHaveURL(/\/locations\?id=\d+/);
    expect(await sideways(page)).toBeLessThanOrEqual(0);
  });
});
