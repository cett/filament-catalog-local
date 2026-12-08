import { expect, test, type Page } from "@playwright/test";
import { createProfile } from "./helpers";

// Journey 5: comparing two filaments, then checking how a material fits a saved printer. The comparison runs on two profiles
// this journey creates, differing in the diameter only; the fit check runs on the printer saved on the equipment page.

const MAKER = "Acme Testfil";
const A = "Journey Cmp PLA";
const B = "Journey Cmp PETG";
let idA = 0;
let idB = 0;

/** The printer form of the equipment page (the dryer has a form of its own, with its own Save button). */
const printerForm = (page: Page) => page.locator("form").filter({ has: page.getByLabel("Printer model (name)") });
/** The fit badge of the plain PLA card. The search finds several PLA entries, so the card is picked by its id. */
const plaFit = (page: Page) => page.locator("article#pla .badge", { hasText: /printer|Borderline|Prints well|Not printable/ });
const dryerForm = (page: Page) => page.locator("form").filter({ has: page.getByLabel("Dryer model (name)") });

test.describe.serial("compare", () => {
  test("two profiles that differ in the diameter only", async ({ page }) => {
    idA = await createProfile(page, { manufacturer: MAKER, product: A, diameter: "1.75" });
    idB = await createProfile(page, { manufacturer: MAKER, product: B, family: "PETG", diameter: "2.85" });
    expect(idA).not.toBe(idB);
  });

  test("with nothing chosen the page asks for a material", async ({ page }) => {
    await page.goto("/compare");
    await expect(page.getByText("Choose at least one material from the list above")).toBeVisible();
  });

  test("choosing the two profiles puts them side by side with their values", async ({ page }) => {
    await page.goto("/compare");
    await page.getByLabel("Narrow the material list").fill("journey cmp");
    await page.getByRole("button", { name: new RegExp(A) }).click();
    await page.getByRole("button", { name: new RegExp(B) }).click();

    await expect(page).toHaveURL(new RegExp(`ids=${idA},${idB}`));
    const table = page.locator("table");
    await expect(table.getByRole("link", { name: new RegExp(A) })).toBeVisible();
    await expect(table.getByRole("link", { name: new RegExp(B) })).toBeVisible();
    const diameter = table.locator("tr").filter({ has: page.getByRole("cell", { name: /^Diameter/ }) });
    await expect(diameter).toContainText("1.75");
    await expect(diameter).toContainText("2.85");
  });

  test("differences only keeps the rows that differ and drops the ones that are equal", async ({ page }) => {
    await page.goto(`/compare?ids=${idA},${idB}`);
    const row = (label: RegExp) => page.locator("table tr").filter({ has: page.getByRole("cell", { name: label }) });
    // neither profile has stock, so the stock row reads the same on both; the diameter and the family differ
    await expect(row(/^My stock/)).toHaveCount(1);

    await page.getByLabel("differences only").check();

    await expect(row(/^My stock/)).toHaveCount(0);
    await expect(row(/^Diameter/)).toHaveCount(1);
    await expect(row(/^Material family/)).toHaveCount(1);
  });
});

test.describe.serial("fit check", () => {
  test("a value out of range is refused and nothing is saved", async ({ page }) => {
    await page.goto("/equipment");
    const form = printerForm(page);
    await form.getByLabel("Printer model (name)").fill("Journey Printer");
    await form.getByLabel("Max. nozzle temperature").fill("700");
    await form.getByRole("button", { name: "Save" }).click();

    await expect(page.getByText("Saved.")).toHaveCount(0);
    await page.goto("/equipment");
    await expect(printerForm(page).getByLabel("Printer model (name)")).toHaveValue("");
  });

  test("before any printer is saved a material shows no fit, only the invitation to enter one", async ({ page }) => {
    await page.goto("/tuttirial?q=PLA");
    await expect(page.getByText("Your equipment isn't set up yet")).toBeVisible();
    await expect(plaFit(page)).toHaveCount(0);
  });

  test("a saved printer and dryer are kept", async ({ page }) => {
    await page.goto("/equipment");
    const printer = printerForm(page);
    await printer.getByLabel("Printer model (name)").fill("Journey Printer");
    await printer.getByLabel("Max. nozzle temperature").fill("260");
    await printer.getByLabel("Max. bed temperature").fill("100");
    await printer.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Saved.")).toBeVisible();

    await page.goto("/equipment");
    const dryer = dryerForm(page);
    await dryer.getByLabel("Dryer model (name)").fill("Journey Dryer");
    await dryer.getByLabel("Maximum temperature").fill("70");
    await dryer.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Saved.")).toBeVisible();

    await page.goto("/equipment");
    await expect(printerForm(page).getByLabel("Printer model (name)")).toHaveValue("Journey Printer");
    await expect(printerForm(page).getByLabel("Max. nozzle temperature")).toHaveValue("260");
    await expect(dryerForm(page).getByLabel("Dryer model (name)")).toHaveValue("Journey Dryer");
  });

  test("PLA is rated ideal for a printer that reaches 260 / 100 degrees", async ({ page }) => {
    await page.goto("/tuttirial?q=PLA");
    await expect(page.getByText("Your equipment isn't set up yet")).toHaveCount(0);
    await expect(plaFit(page)).toHaveText("Ideal for your printer");
  });

  test("the same PLA is only borderline once the saved printer reaches 200 / 60 degrees", async ({ page }) => {
    await page.goto("/equipment");
    const printer = printerForm(page);
    await printer.getByLabel("Max. nozzle temperature").fill("200");
    await printer.getByLabel("Max. bed temperature").fill("60");
    await printer.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Saved.")).toBeVisible();

    await page.goto("/tuttirial?q=PLA");
    await expect(plaFit(page)).toHaveText("Borderline");
  });
});
