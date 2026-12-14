import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { field } from "./helpers";

// Journey 7: "Fill from the catalogue" on the New filament page. The catalogue address of the app under test is a local stand-in
// (e2e/catalog-stub.mjs) that serves the real sample of the public catalogue, so no journey reaches the internet. The app keeps
// one catalogue list per process, so the journey is ordered: it starts with the catalogue unreachable (no list yet), then brings
// it up, and only then looks at the stale and the refused-file states, which need a list that was already loaded.

const STUB = `http://127.0.0.1:${process.env.E2E_STUB_PORT}`;
const NEW = "/filaments/new";
const SEARCH = `${NEW}?q=budget`;
const DARK_GREEN = "3dprintingcanada_petg_budgetdarkgreen_1000_175_n";
const LATTE = "3dprintingcanada_pla_budgetlatte_1000_175_n";

const setMode = async (request: APIRequestContext, mode: "ok" | "down" | "garbage") => {
  const res = await request.post(`${STUB}/__mode/${mode}`);
  expect(res.ok()).toBe(true);
};

/** How many requests the catalogue address has received since the stub started. */
const requestsSoFar = async (request: APIRequestContext): Promise<number> => {
  const res = await request.get(`${STUB}/__stats`);
  return ((await res.json()) as { requests: number }).requests;
};

const section = (page: Page) => page.locator("section", { has: page.getByRole("heading", { name: "Fill from the catalogue" }) });
const row = (page: Page, id: string) => page.locator(`li[data-catalog-id="${id}"]`);
const refresh = (page: Page) => page.getByRole("button", { name: "Refresh now" });

test.describe.serial("fill from the catalogue", () => {
  test.afterAll(async ({ request }) => {
    await setMode(request, "ok");
  });

  // the app under test starts with the public address; the journey points it at the stand-in, on the Settings page, as a person would
  test("the catalogue address is set on the Settings page", async ({ page }) => {
    await page.goto("/settings");
    const card = page.locator("form", { has: page.getByRole("heading", { name: "Catalogue search" }) });
    await card.getByLabel("Address of the list").fill(`${STUB}/filaments.json`);
    await card.getByRole("button", { name: "Save" }).click();
    await expect(card.getByRole("status")).toHaveText("Saved.");
  });

  test("opening the page, and a query that is too short, ask the catalogue nothing", async ({ page, request }) => {
    // every journey before this one opened the New filament page (many times, and the catalogue was switched on and reachable
    // all along): not one of those page opens asked the catalogue anything
    expect(await requestsSoFar(request)).toBe(0);

    await setMode(request, "down");
    const before = await requestsSoFar(request);

    await page.goto(NEW);
    await expect(section(page)).toBeVisible();
    await expect(section(page)).toContainText("Source: SpoolmanDB (MIT licence)");
    await expect(section(page).getByRole("link", { name: "SpoolmanDB" })).toHaveAttribute("href", "https://github.com/Donkie/SpoolmanDB");
    // nothing was searched, so there is nothing to refresh
    await expect(refresh(page)).toHaveCount(0);

    await page.goto(`${NEW}?q=ab`);
    await expect(page.getByText("Type at least 3 characters to search.")).toBeVisible();

    expect(await requestsSoFar(request)).toBe(before);
  });

  test("with the catalogue unreachable the search says so, and the form still fills in by hand and saves", async ({ page, request }) => {
    const before = await requestsSoFar(request);

    await page.goto(SEARCH);
    await expect(page.getByRole("status").filter({ hasText: "The catalogue is not available right now." })).toBeVisible();
    await expect(refresh(page)).toBeVisible();
    expect(await requestsSoFar(request)).toBe(before + 1);

    // the rest of the page does not care: the manual entry works from this very page
    await field(page, "manufacturer").fill("Acme Testfil");
    await field(page, "productName").fill("Journey Offline PLA");
    await field(page, "materialFamily").selectOption("PLA");
    await field(page, "diameterMm").fill("1.75");
    await page.getByRole("button", { name: "Create filament" }).click();
    await expect(page).toHaveURL(/\/filaments\/\d+\?ok=/);
    await expect(page.getByRole("heading", { level: 1, name: "Journey Offline PLA" })).toBeVisible();
  });

  test('a failed download is not repeated at once, and "Refresh now" asks again', async ({ page, request }) => {
    const before = await requestsSoFar(request);
    await page.goto(SEARCH);
    await expect(page.getByText("The catalogue is not available right now.")).toBeVisible();
    // the wait after a failure: this search did not go out again
    expect(await requestsSoFar(request)).toBe(before);

    await setMode(request, "ok");
    await refresh(page).click();

    await expect(section(page).getByText("2 products found")).toBeVisible();
    await expect(page.getByText("The catalogue is not available right now.")).toHaveCount(0);
    await expect(refresh(page)).toHaveCount(0);
    expect(await requestsSoFar(request)).toBe(before + 1);
  });

  test("a result is picked: the form is filled from it, every value is a secondary source, the colour name stays empty", async ({
    page,
  }) => {
    await page.goto(SEARCH);
    await expect(row(page, DARK_GREEN)).toContainText("3D Printing Canada Budget Dark Green");
    await expect(row(page, DARK_GREEN)).toHaveAttribute("data-decision", "new");
    await row(page, DARK_GREEN).getByRole("link", { name: "Fill in" }).click();

    await expect(page).toHaveURL(new RegExp(`catalog=${DARK_GREEN}`));
    await expect(page.getByText("Filled from the catalogue: 3D Printing Canada Budget Dark Green")).toBeVisible();
    await expect(field(page, "manufacturer")).toHaveValue("3D Printing Canada");
    await expect(field(page, "productName")).toHaveValue("Budget Dark Green");
    await expect(field(page, "materialFamily")).toHaveValue("PETG");
    await expect(field(page, "diameterMm")).toHaveValue("1.75");
    await expect(field(page, "netWeightG")).toHaveValue("1000");
    await expect(field(page, "colorName")).toHaveValue("");
    await expect(page.locator('[name="o.manufacturer"]')).toHaveValue("secondary");
    await expect(page.locator('[name="o.netWeightG"]')).toHaveValue("secondary");
    // the back link keeps the search
    await expect(page.getByRole("link", { name: "Back to the results" })).toHaveAttribute("href", /q=budget/);
  });

  test("another result picked on the same page replaces the form: nothing of the first one is left", async ({ page }) => {
    await page.goto(SEARCH);
    await row(page, DARK_GREEN).getByRole("link", { name: "Fill in" }).click();
    await expect(field(page, "productName")).toHaveValue("Budget Dark Green");
    // an edit of the user in the first form must not survive the next pick either
    await field(page, "sku").fill("typed-by-hand");

    await page.getByRole("link", { name: "Back to the results" }).click();
    await row(page, LATTE).getByRole("link", { name: "Fill in" }).click();

    await expect(page.getByText("Filled from the catalogue: 3D Printing Canada Budget Latte")).toBeVisible();
    await expect(field(page, "productName")).toHaveValue("Budget Latte");
    await expect(field(page, "materialFamily")).toHaveValue("PLA");
    await expect(field(page, "sku")).toHaveValue("");
  });

  test("a product that is already in the app cannot be picked a second time: the second save is refused and names the profile", async ({
    page,
    browser,
  }) => {
    // two tabs on the same pick (the race of two pages): the first saves, the second must be stopped by the server
    const pick = `${SEARCH}&catalog=${DARK_GREEN}`;
    await page.goto(pick);
    await expect(field(page, "productName")).toHaveValue("Budget Dark Green");

    const other = await browser.newPage();
    await other.goto(pick);
    await other.getByRole("button", { name: "Create filament" }).click();
    await expect(other).toHaveURL(/\/filaments\/\d+\?ok=/);
    const savedUrl = other.url();
    await other.close();

    await page.getByRole("button", { name: "Create filament" }).click();
    const alert = page.getByRole("alert").filter({ hasText: "Could not save:" });
    await expect(alert).toContainText("This product is already in the app: 3D Printing Canada Budget Dark Green");
    await expect(page).toHaveURL(/\/filaments\/new/);
    // what was filled in is still there
    await expect(field(page, "productName")).toHaveValue("Budget Dark Green");
    expect(savedUrl).toMatch(/\/filaments\/\d+/);
  });

  test("the saved profile has the catalogue values as a secondary source, and the source row", async ({ page }) => {
    await page.goto(`${SEARCH}&catalog=${LATTE}`);
    await expect(field(page, "productName")).toHaveValue("Budget Latte");
    await page.getByRole("button", { name: "Create filament" }).click();

    await expect(page).toHaveURL(/\/filaments\/\d+\?ok=/);
    await expect(page.getByRole("heading", { level: 1, name: "Budget Latte" })).toBeVisible();
    await expect(page.getByRole("status")).toContainText("Saved");
    // the data sheet carries the web (secondary) origin of what came from the catalogue
    await expect(page.getByText("WEB").first()).toBeVisible();
    // the source section lists the catalogue, retrieved today, as a secondary source
    const sources = page.locator("#forrasok");
    await expect(sources).toContainText("SpoolmanDB: 3D Printing Canada, Budget Latte");
    await expect(sources).toContainText("Secondary web source");
    await expect(sources).toContainText("materialFamily");
    await expect(sources.getByRole("link").first()).toHaveAttribute("href", "https://donkie.github.io/SpoolmanDB/");
  });

  test('the search shows the saved product as "Already in the app", with a link to it and no way to pick it', async ({ page }) => {
    await page.goto(SEARCH);
    await expect(row(page, LATTE)).toHaveAttribute("data-decision", "match");
    await expect(row(page, LATTE)).toContainText("Already in the app");
    await expect(row(page, LATTE).getByRole("link", { name: "Fill in" })).toHaveCount(0);
    await expect(row(page, LATTE).getByRole("link", { name: /Budget Latte/ })).toHaveAttribute("href", /\/filaments\/\d+/);
    // the other result was saved by the two-tab journey above: it is "already there" as well
    await expect(row(page, DARK_GREEN)).toHaveAttribute("data-decision", "match");
    await expect(row(page, DARK_GREEN).getByRole("link", { name: "Fill in" })).toHaveCount(0);
  });

  test("an entry that is not in the list any more says so, and the form is empty and works", async ({ page }) => {
    await page.goto(`${SEARCH}&catalog=no-such-entry`);
    await expect(page.getByRole("alert").filter({ hasText: "That catalogue entry has changed in the meantime." })).toBeVisible();
    await expect(field(page, "manufacturer")).toHaveValue("");
    await field(page, "manufacturer").fill("Acme Testfil");
    await expect(field(page, "manufacturer")).toHaveValue("Acme Testfil");
  });

  test("a refresh that fails keeps the list searchable and says how old it is; a file that is not a catalogue is refused the same way", async ({
    page,
    request,
  }) => {
    await page.goto(SEARCH);
    await expect(refresh(page)).toHaveCount(0);

    await setMode(request, "down");
    await page.goto(`${SEARCH}&refresh=1`);
    await expect(page.getByRole("status").filter({ hasText: "you are searching an older copy from" })).toBeVisible();
    await expect(section(page).getByText("2 products found")).toBeVisible();
    await expect(refresh(page)).toBeVisible();

    await setMode(request, "garbage");
    await page.goto(`${SEARCH}&refresh=1`);
    await expect(page.getByRole("status").filter({ hasText: "is not a usable catalogue" })).toBeVisible();
    await expect(section(page).getByText("2 products found")).toBeVisible();

    // and when the catalogue is back, one click clears the notice
    await setMode(request, "ok");
    await refresh(page).click();
    await expect(page.getByRole("status").filter({ hasText: "is not a usable catalogue" })).toHaveCount(0);
    await expect(refresh(page)).toHaveCount(0);
  });
});
