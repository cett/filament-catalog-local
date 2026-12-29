import { expect, test } from "@playwright/test";
import { createProfile } from "./helpers";

// Journey 28 (review of 68/2b, review): a spool whose place is a LINKED slot, with a 60-character innermost name
// that has no space to wrap at, under a shelf. On the dashboard at 390 px the tile fits, the page does not scroll sideways, the
// innermost name stays inside the tile, and the place line takes the slot colour (the theme's info colour), not the default text
// colour. The places are made through the REST endpoint (the places page comes in a later step), with a token from the REST card.

const SHELF = "Polc vegyes";
// 60 characters, no space: the longest innermost name a single line must still fit at 390 px
const SLOT = "Legbelso-rekesz-AMS-egyseg-szerszamfiok-tizenketto-nagyon-ho";
const INFO_RGB = "rgb(122, 168, 255)"; // --color-info of the theme (#7aa8ff)

const card = (page: import("@playwright/test").Page) => page.locator("section").filter({ has: page.locator("#settings-rest-enabled") });
const restForm = (page: import("@playwright/test").Page) =>
  card(page)
    .locator("form")
    .filter({ has: page.locator("#settings-rest-enabled") });

test.describe.serial("dashboard linked place", () => {
  test("a linked slot with a 60-character name fits on the dashboard at 390 px, takes the slot colour, and does not scroll sideways", async ({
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

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Open spools" })).toBeVisible();

    const tile = page.locator("div.group").filter({ hasText: "Journey Linked PLA" }).first();
    const place = tile.getByRole("link", { name: SLOT });
    await expect(place).toHaveCount(1);
    await expect(place).toHaveAttribute("href", /\/locations\?id=\d+/);
    await expect(place).toHaveCSS("color", INFO_RGB);

    const tileBox = await tile.boundingBox();
    expect(tileBox?.width ?? 0).toBeLessThanOrEqual(390);
    const name = place.getByText(SLOT, { exact: true });
    const nameBox = await name.boundingBox();
    const placeBox = await place.boundingBox();
    expect(nameBox).not.toBeNull();
    expect(placeBox).not.toBeNull();
    // the whole name is inside the place line, and the place line inside the tile
    expect((nameBox?.x ?? 0) + (nameBox?.width ?? 0)).toBeLessThanOrEqual((placeBox?.x ?? 0) + (placeBox?.width ?? 0) + 1);
    expect((placeBox?.x ?? 0) + (placeBox?.width ?? 0)).toBeLessThanOrEqual((tileBox?.x ?? 0) + (tileBox?.width ?? 0) + 1);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    // the REST switch goes back off, so the journeys after this one see the default state
    await page.goto("/settings");
    await card(page).locator("#settings-rest-enabled").uncheck();
    await restForm(page).getByRole("button", { name: "Save", exact: true }).click();
    await expect(restForm(page).getByRole("status")).toHaveText("Saved.");
  });
});
