import { expect, test, type Page } from "@playwright/test";
import { createProfile } from "./helpers";

// The cost statistics page. The journey buys one spool at a unit price, logs a print on it, and reads the page: the summary, the
// month and material tables, a click from a material to the print list, and the filters that empty the page. Then the same page
// in Hungarian on a 375 px screen: no sideways scrolling, and no console errors.

const SELLER = "Journey Costs Shop";
const PRINT = "Costs print";
const MATERIAL = "PLA";
let profileId = 0;

async function buyAndPrint(page: Page): Promise<void> {
  profileId = await createProfile(page, { manufacturer: "Acme Costfil", product: "Journey Costs PLA", netWeight: "1000" });
  await page.goto("/purchases/new");
  await page.getByLabel("Seller / shop").fill(SELLER);
  await page.getByLabel("Filament (material profile)").first().selectOption({ label: "Acme Costfil · Journey Costs PLA · 1000 g" });
  await page.getByLabel("Qty").first().fill("1");
  await page.getByLabel("Unit price").first().fill("1000");
  await page.getByRole("button", { name: "Record purchase" }).click();
  await expect(page).toHaveURL(/\/purchases\?ok=/);

  await page.goto(`/filaments/${profileId}`);
  await page.getByLabel(/Log filament used/).click();
  const form = page.locator("details").filter({ has: page.getByLabel(/Log filament used/) });
  await form.getByLabel("Name (the item)").fill(PRINT);
  await form.getByLabel("Used (g)").fill("100");
  await form.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByRole("status")).toContainText("Event recorded");
}

test.describe.serial("cost statistics", () => {
  test("a print with a stored cost shows in the summary, the month table and the material table", async ({ page }) => {
    await buyAndPrint(page);

    await page.goto("/costs");
    await expect(page.getByRole("heading", { level: 1, name: "Costs" })).toBeVisible();
    // the cost tile shows money, not grams. The journey does not check the amount: the database holds the prints of the other
    // specs too, so the total is whatever they add up to.
    const costTile = page.locator("div.card").filter({ has: page.locator("dt", { hasText: "Material cost" }) });
    await expect(costTile.locator("dd")).toContainText("HUF");
    await expect(costTile.locator("dd")).not.toContainText(" g");
    await expect(page.getByRole("img", { name: "Monthly material cost, by material family" })).toBeVisible();
    await expect(page.locator("#costs-material")).toContainText(MATERIAL);
  });

  test("a click on the material opens the print list on the same material, with the print in it", async ({ page }) => {
    await page.goto("/costs");
    await page.locator("#costs-material").getByRole("link", { name: MATERIAL }).click();
    await expect(page).toHaveURL(/\/prints\?material=PLA/);
    await expect(page.locator("table tbody tr").filter({ hasText: PRINT })).toBeVisible();
  });

  test("a filter that matches no print empties the page, and a clear link brings it back", async ({ page }) => {
    // the material is one that no print has: the other journeys leave failed prints behind, so the outcome filter cannot be used here
    await page.goto("/costs?material=No%20such%20material");
    await expect(page.getByText("No print matches these filters")).toBeVisible();
    await page.getByRole("link", { name: "Clear" }).click();
    await expect(page).toHaveURL(/\/costs$/);
    await expect(page.locator("#costs-material")).toContainText(MATERIAL);
  });

  test("a click on a maker row fills the maker box, a material change keeps the maker, and Clear filters empties the boxes", async ({
    page,
  }) => {
    await page.goto("/costs");
    await page.locator("#costs-maker").getByRole("link", { name: "Acme Costfil" }).click();
    await expect(page).toHaveURL(/maker=Acme(\+|%20)Costfil/);
    // the box shows the maker of the row, not "Any" (the form used to keep the value it was first drawn with)
    await expect(page.locator("select[name=maker]")).toHaveValue("Acme Costfil");

    await page.locator("select[name=material]").selectOption(MATERIAL);
    await expect(page).toHaveURL(/maker=Acme(\+|%20)Costfil/);
    await expect(page).toHaveURL(/material=PLA/);
    await expect(page.locator("select[name=maker]")).toHaveValue("Acme Costfil");

    await page.getByRole("link", { name: "Clear" }).click();
    await expect(page).toHaveURL(/\/costs$/);
    await expect(page.locator("select[name=maker]")).toHaveValue("");
    await expect(page.locator("select[name=material]")).toHaveValue("");
  });

  test("Back and Forward after a maker row click draw the maker box from the URL, and a later change keeps the maker", async ({ page }) => {
    await page.goto("/costs");
    await page.locator("#costs-maker").getByRole("link", { name: "Acme Costfil" }).click();
    await expect(page).toHaveURL(/maker=Acme(\+|%20)Costfil/);
    await expect(page.locator("select[name=maker]")).toHaveValue("Acme Costfil");

    await page.goBack();
    await expect(page).toHaveURL(/\/costs$/);
    await expect(page.locator("select[name=maker]")).toHaveValue("");

    await page.goForward();
    await expect(page).toHaveURL(/maker=Acme(\+|%20)Costfil/);
    await expect(page.locator("select[name=maker]")).toHaveValue("Acme Costfil");

    await page.locator("select[name=material]").selectOption(MATERIAL);
    await expect(page).toHaveURL(/material=PLA/);
    await expect(page).toHaveURL(/maker=Acme(\+|%20)Costfil/);
    await expect(page.locator("select[name=maker]")).toHaveValue("Acme Costfil");
  });

  test("Back after two own submits shows the first state in the boxes, and the next change keeps the first filter", async ({ page }) => {
    await page.goto("/costs");
    await page.locator("select[name=material]").selectOption(MATERIAL);
    await expect(page).toHaveURL(/material=PLA/);
    await page.locator("select[name=maker]").selectOption("Acme Costfil");
    await expect(page).toHaveURL(/maker=Acme(\+|%20)Costfil/);

    await page.goBack();
    await expect(page).toHaveURL(/material=PLA/);
    await expect(page).not.toHaveURL(/maker=Acme/);
    await expect(page.locator("select[name=material]")).toHaveValue(MATERIAL);
    await expect(page.locator("select[name=maker]")).toHaveValue("");

    await page.locator("select[name=maker]").selectOption("Acme Costfil");
    await expect(page).toHaveURL(/material=PLA/);
    await expect(page).toHaveURL(/maker=Acme(\+|%20)Costfil/);
  });

  test("on the print list, Back and Forward after a material choice draw the box from the URL", async ({ page }) => {
    await page.goto("/prints");
    await page.locator("select[name=material]").selectOption(MATERIAL);
    await expect(page).toHaveURL(/material=PLA/);

    await page.goBack();
    await expect(page.locator("select[name=material]")).toHaveValue("");

    await page.goForward();
    await expect(page).toHaveURL(/material=PLA/);
    await expect(page.locator("select[name=material]")).toHaveValue(MATERIAL);
  });

  test("the yearly switch survives a filter change, and a year row opens its months with the window in the boxes", async ({ page }) => {
    await page.goto("/costs");
    const print = page.locator("#costs-monthly");
    await print.getByRole("group", { name: "Print cost by month or year" }).getByRole("link", { name: "Yearly" }).click();
    await expect(page).toHaveURL(/scale=year/);
    await expect(page.getByRole("img", { name: "Yearly material cost, by material family" })).toBeVisible();
    // the one choice drives the spend too
    await expect(page.locator("#costs-spend th").first()).toHaveText("Year");

    await page.locator("select[name=material]").selectOption(MATERIAL);
    await expect(page).toHaveURL(/material=PLA/);
    await expect(page).toHaveURL(/scale=year/);
    await expect(page.getByRole("img", { name: "Yearly material cost, by material family" })).toBeVisible();

    const year = String(new Date().getFullYear());
    await print.getByRole("link", { name: year, exact: true }).click();
    await expect(page.getByRole("img", { name: "Monthly material cost, by material family" })).toBeVisible();
    const from = page.locator("input[name=from]");
    const to = page.locator("input[name=to]");
    // the boxes show the window of the link, and the next filter change sends it on
    await expect(from).toHaveValue(new RegExp(`^${year}-`));
    await expect(to).toHaveValue(new RegExp(`^${year}-`));
    const window = [await from.inputValue(), await to.inputValue()];
    await page.locator("select[name=material]").selectOption("");
    await expect(page).toHaveURL(/material=(&|$)/);
    await expect(page).toHaveURL(new RegExp(`from=${window[0]}&to=${window[1]}`));
    await expect(from).toHaveValue(window[0]);
    await expect(to).toHaveValue(window[1]);
  });

  test("Clear filters empties the boxes on the print list and the catalogue, and typing in the search keeps the focus", async ({
    page,
  }) => {
    await page.goto("/prints?material=PLA&q=abc");
    await page.getByRole("link", { name: "Clear" }).click();
    await expect(page).toHaveURL(/\/prints$/);
    // the navigation bar has a search box named q too: the boxes are found by their labels
    const printSearch = page.getByRole("searchbox", { name: "Search by print name" });
    await expect(printSearch).toHaveValue("");
    await expect(page.locator("select[name=material]")).toHaveValue("");

    await printSearch.click();
    await page.keyboard.type("Costs");
    // the search submits after its short wait: the URL takes the text, and the box keeps the focus and the text
    await expect(page).toHaveURL(/q=Costs/);
    await expect(printSearch).toBeFocused();
    await expect(printSearch).toHaveValue("Costs");

    await page.goto("/catalog?q=zzz");
    await page.getByRole("link", { name: /Clear/ }).click();
    // the catalogue keeps its view choice in the address after Clear
    await expect(page).toHaveURL(/\/catalog(\?view=cards)?$/);
    await expect(page.getByLabel("Search the catalog", { exact: true })).toHaveValue("");
  });

  test("the print list filters on an unknown cost, and the box shows as ticked", async ({ page }) => {
    await page.goto("/prints?cost=unknown");
    await expect(page.getByLabel("Unknown cost only")).toBeChecked();
    await expect(page.locator("table tbody tr").filter({ hasText: PRINT })).toHaveCount(0);
  });

  test("the page in Hungarian at 375 px: no sideways scrolling, and no console errors", async ({ page, context }) => {
    await context.addCookies([{ name: "fc_lang", value: "hu", domain: "127.0.0.1", path: "/" }]);
    const errors: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/costs");
    await expect(page.getByRole("heading", { level: 1, name: "Költségek" })).toBeVisible();
    await expect(page.locator("#costs-material")).toContainText(MATERIAL);
    const sideways = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(sideways).toBeLessThanOrEqual(0);
    // the yearly view, with the two switches in the section heads
    await page.goto("/costs?scale=year");
    await expect(page.locator("#costs-monthly th").first()).toHaveText("Év");
    const yearlySideways = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(yearlySideways).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });

  for (const lang of ["hu", "en"] as const) {
    test(`at 375 px in ${lang}, the chart's labels do not overlap and the first column of the tables is wide enough`, async ({
      page,
      context,
    }) => {
      await context.addCookies([{ name: "fc_lang", value: lang, domain: "127.0.0.1", path: "/" }]);
      await page.setViewportSize({ width: 375, height: 812 });
      await page.goto("/costs");
      const labels = page.locator("#costs-monthly svg text");
      await expect(labels.first()).toBeAttached();
      const boxes = await labels.evaluateAll((els) =>
        els.map((el) => {
          const r = el.getBoundingClientRect();
          return { text: el.textContent ?? "", left: r.left, right: r.right, top: r.top, bottom: r.bottom };
        }),
      );
      // the twelve month labels, and the year under the first column and each January
      expect(boxes.length).toBeGreaterThanOrEqual(12);
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i];
          const b = boxes[j];
          const overlap = a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
          expect(overlap, `"${a.text}" and "${b.text}" overlap`).toBe(false);
        }
      }
      // 10rem: the first column is not squeezed, so a name is not broken letter by letter
      for (const table of ["#costs-material", "#costs-maker", "#costs-color"]) {
        const width = await page
          .locator(`${table} tbody tr td:first-child`)
          .first()
          .evaluate((el) => el.getBoundingClientRect().width);
        expect(width, `first column of ${table}`).toBeGreaterThanOrEqual(159);
      }
    });
  }

  test("a filament with no stored cost shows a dash for its cost, and the link to its prints keeps the window", async ({ page }) => {
    const id = await createProfile(page, { manufacturer: "Acme Costfil", product: "Journey Costs PETG", family: "PETG" });
    await page.getByText("Add spool without a purchase").click();
    const add = page.locator("form").filter({ has: page.getByRole("button", { name: "Add spool" }) });
    await add.getByLabel("Purchased weight (g)").fill("1000");
    await add.getByRole("button", { name: "Add spool" }).click();
    await expect(page).toHaveURL(new RegExp(`/filaments/${id}\\?ok=`));

    // a print on a spool with no purchase price: its cost is not stored, so it is unknown
    await page.goto(`/filaments/${id}`);
    await page.getByLabel(/Log filament used/).click();
    const form = page.locator("details").filter({ has: page.getByLabel(/Log filament used/) });
    await form.getByLabel("Name (the item)").fill("Costs unknown print");
    await form.getByLabel("Used (g)").fill("50");
    await form.getByRole("button", { name: "Log it" }).click();
    await expect(page.getByRole("status")).toContainText("Event recorded");

    const year = new Date().getFullYear();
    await page.goto(`/costs?profile=${id}&from=${year}-01-01&to=${year}-12-31`);
    const costTile = page.locator("div.card").filter({ has: page.locator("dt", { hasText: "Material cost" }) });
    await expect(costTile.locator("dd")).toHaveText("—");
    const link = page.getByRole("link", { name: "Show these prints" });
    await expect(link).toBeVisible();
    const href = new URL((await link.getAttribute("href")) ?? "", "http://localhost");
    expect(href.pathname).toBe("/prints");
    expect(href.searchParams.get("cost")).toBe("unknown");
    expect(href.searchParams.get("from")).toBe(`${year}-01-01`);
    expect(href.searchParams.get("to")).toBe(`${year}-12-31`);
  });
});
