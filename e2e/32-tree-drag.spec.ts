import { expect, test, type Page } from "@playwright/test";

// Journey 32: dragging a place in the Locations tree. On a desktop a drag onto another place opens the Move window with that place
// chosen, the approval moves it, and a click on a row still selects it. On a touch screen the rows are not draggable, the help line
// is not shown, and the Move button does the move. The journey uses its own names.

const ROOM = "Drag Room";
const BOX = "Drag Box";
const SHELF = "Drag Shelf";

const dialog = (page: Page) => page.getByRole("dialog");
const status = (page: Page) => page.getByRole("status");
const tree = (page: Page) => page.getByRole("region", { name: "Place tree" });
const row = (page: Page, name: string) => tree(page).getByRole("link", { name: new RegExp(`^${name}`) });

async function newRoot(page: Page, name: string, kind: string) {
  await page.goto("/locations");
  await page.getByRole("button", { name: /^\+ (First place|New top-level place)$/ }).click();
  await dialog(page).locator('input[name="name"]').fill(name);
  await dialog(page).locator('select[name="kind"]').selectOption(kind);
  await dialog(page).getByRole("button", { name: "Create" }).click();
  await expect(status(page)).toHaveText(`Created: ${name}`);
}

test.describe.serial("dragging a place on a desktop", () => {
  test("two top-level places and a shelf in the first one are made", async ({ page }) => {
    await newRoot(page, ROOM, "room");
    await newRoot(page, BOX, "box");
    await row(page, ROOM).click();
    await page.getByRole("button", { name: "+ New place here" }).click();
    await dialog(page).locator('input[name="name"]').fill(SHELF);
    await dialog(page).locator('select[name="kind"]').selectOption("shelf");
    await dialog(page).getByRole("button", { name: "Create" }).click();
    await expect(status(page)).toHaveText(`Created: ${ROOM} / ${SHELF}`);
  });

  test("a drag onto the other place opens the window with it chosen, and nothing moves before the approval", async ({ page }) => {
    await page.goto("/locations");
    await row(page, SHELF).dragTo(row(page, BOX));
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page).getByRole("radio", { name: BOX })).toBeChecked();
    await expect(status(page)).toHaveCount(0);
    await expect(row(page, SHELF)).toHaveText(new RegExp(SHELF));
    await expect(tree(page).getByRole("link", { name: new RegExp(`^${ROOM}`) })).toBeVisible();
  });

  test("the approval moves the shelf, and a click on its row still selects it", async ({ page }) => {
    await page.goto("/locations");
    await row(page, SHELF).dragTo(row(page, BOX));
    await dialog(page).getByRole("button", { name: "Move", exact: true }).click();
    await expect(status(page)).toHaveText(`Moved: ${BOX} / ${SHELF}. Spools affected: 0.`);
    await row(page, SHELF).click();
    await expect(page.getByRole("heading", { level: 2, name: SHELF })).toBeVisible();
    await expect(row(page, SHELF)).toHaveAttribute("aria-current", "page");
  });
});

test.describe("dragging a place on a touch screen", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 740 } });

  test("the rows are not draggable, the help line is not shown, and the Move button moves the place to the top level", async ({ page }) => {
    await page.goto("/locations");
    const coarse = await page.evaluate(() => matchMedia("(pointer: coarse)").matches && !matchMedia("(pointer: fine)").matches);
    expect(coarse).toBe(true);
    await expect(row(page, SHELF)).toHaveJSProperty("draggable", false);
    await expect(page.getByText("Can also be moved by dragging")).toHaveCount(0);

    await row(page, SHELF).click();
    await page.getByRole("button", { name: "Move", exact: true }).click();
    await dialog(page).getByRole("radio", { name: "Top level" }).check();
    await dialog(page).getByRole("button", { name: "Move", exact: true }).click();
    await expect(status(page)).toHaveText(`Moved: ${SHELF}. Spools affected: 0.`);
  });
});
