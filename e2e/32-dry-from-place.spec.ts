import { expect, test, type Page } from "@playwright/test";
import { createProfile } from "./helpers";

// Journey 31: drying from a place, at phone width. A dryer is added and bound to a new place, the drying of the spool there
// is recorded through the place's "Dry" link, and the dryer is removed after the question in its card. The journey uses its
// own names and works with or without a dryer left by an earlier one.

// a long model name on purpose: the dryer badge of the Locations page and of the Slots tab has to wrap on a phone
const DRYER = "Journey Dry Box Professional Series Twin Chamber 2000 Extended";
const PLACE = "Dryer Shelf";
const UNIT = "Dryer AMS";

const dialog = (page: Page) => page.getByRole("dialog");
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const section = (page: Page) => page.getByRole("region", { name: "Start a drying from a place" });
/** The card of this journey's dryer, whether it is the default one or one of the list. */
const dryerCard = (page: Page) => page.locator("form").filter({ has: page.locator(`input[name="name"][value="${DRYER}"]`) });

test.use({ viewport: { width: 360, height: 800 } });

test.describe.serial("drying from a place", () => {
  test("a dryer is bound to a place, and the spool there is dried from it", async ({ page }) => {
    await page.goto("/equipment");
    const add = page.getByText("Add a dryer", { exact: true });
    // with no dryer yet the dryer card itself takes the first one; otherwise there is a panel that adds one
    let form = page.locator("form").filter({ has: page.getByLabel("Dryer model (name)") });
    if (await add.count()) {
      await add.click();
      form = page.locator("details form");
    }
    await form.getByLabel("Dryer model (name)").fill(DRYER);
    await form.getByLabel("Maximum temperature").fill("70");
    await form.getByRole("button", { name: "Save" }).click();
    await expect(dryerCard(page)).toContainText("no place yet");

    await page.goto("/locations");
    await page.getByRole("button", { name: /^\+ (First place|New top-level place)$/ }).click();
    await dialog(page).locator('input[name="name"]').fill(PLACE);
    await dialog(page).locator('select[name="dryerId"]').selectOption({ label: DRYER });
    await dialog(page).getByRole("button", { name: "Create" }).click();
    await expect(page.getByRole("status")).toHaveText(`Created: ${PLACE}`);

    await createProfile(page, { manufacturer: "Acme Testfil", product: "Journey Dryer PLA", netWeight: "1000" });
    await page.getByText("Add spool without a purchase").click();
    const spool = page.locator("form").filter({ has: page.getByRole("button", { name: "Add spool" }) });
    await spool.getByRole("button", { name: /^Location/ }).click();
    await spool.getByRole("combobox", { name: "Search the places" }).fill(PLACE);
    await spool.getByRole("combobox", { name: "Search the places" }).press("Enter");
    await spool.getByRole("button", { name: "Add spool" }).click();
    await expect(page.getByText("Spool added")).toBeVisible();

    await page.goto("/locations");
    await page.getByRole("link", { name: PLACE }).first().click();
    await expect(page.getByRole("heading", { level: 2, name: PLACE })).toBeVisible();
    expect(await sideways(page)).toBe(0);
    await page.getByRole("link", { name: "Dry", exact: true }).click();
    await expect(page).toHaveURL(/\/equipment\?place=\d+/);
    await expect(section(page)).toContainText("Ticked for you: the 1 spools of the place.");
    await expect(section(page).getByRole("checkbox")).toBeChecked();
    await section(page)
      .getByRole("textbox", { name: /^Temperature/ })
      .fill("45");
    await section(page).getByRole("textbox", { name: "Time (hours)" }).fill("4");
    expect(await sideways(page)).toBe(0);
    await section(page).getByRole("button", { name: "Record the drying (1 spools)" }).click();
    await expect(section(page)).toContainText("Recorded: the drying of 1 spools.");
    // another click would record the same drying again
    await expect(section(page).getByRole("button", { name: "Record the drying (1 spools)" })).toBeDisabled();
  });

  test("a unit of the Slots tab with the long dryer name fits a phone", async ({ page }) => {
    await page.goto("/locations");
    await page.getByRole("button", { name: /^\+ (First place|New top-level place)$/ }).click();
    await dialog(page).locator('input[name="name"]').fill(UNIT);
    await dialog(page).locator('select[name="kind"]').selectOption("ams");
    await dialog(page).locator('select[name="dryerId"]').selectOption({ label: DRYER });
    await dialog(page).getByRole("button", { name: "Create" }).click();
    await expect(page.getByRole("status")).toHaveText(`Created: ${UNIT}`);
    await expect(page.getByRole("heading", { level: 2, name: UNIT })).toBeVisible();
    await page.getByRole("button", { name: "+ New place here", exact: true }).click();
    await dialog(page).locator('input[name="name"]').fill("1");
    await dialog(page).locator('select[name="kind"]').selectOption("slot");
    await dialog(page).getByRole("button", { name: "Create" }).click();
    await expect(page.getByRole("status")).toHaveText(`Created: ${UNIT} / 1`);

    await page.goto("/locations?tab=slots");
    await expect(page.getByRole("link", { name: `Dry the spools of ${UNIT}` })).toBeVisible();
    expect(await sideways(page)).toBe(0);
  });

  test("the dryer is removed after the question in its card, and the place loses its link", async ({ page }) => {
    await page.goto("/equipment");
    const card = dryerCard(page);
    await card.getByRole("button", { name: /^(Delete|Clear details)$/ }).click();
    const question = card.getByRole("alert");
    await expect(question).toContainText("Its link is removed (");
    await expect(question).toContainText(PLACE);
    expect(await sideways(page)).toBe(0);
    await question.getByRole("button", { name: /^(Delete|Clear details)$/ }).click();
    await expect(dryerCard(page)).toHaveCount(0);
    await expect(section(page)).toHaveCount(0);

    await page.goto("/locations");
    await page.getByRole("link", { name: PLACE }).first().click();
    await expect(page.getByRole("heading", { level: 2, name: PLACE })).toBeVisible();
    await expect(page.getByRole("link", { name: "Dry", exact: true })).toHaveCount(0);
  });
});
