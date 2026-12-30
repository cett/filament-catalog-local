import { expect, test, type Page } from "@playwright/test";

// Journey 32: dragging a place in the Locations tree. On a desktop a drag onto another place opens the Move window with that place
// chosen, a cancel leaves the place where it was, and while a place is dragged no row moves (not over an accepting row, not over a
// refused one). The approval moves the shelf, and a click on its row still selects it. On a touch screen the rows are not draggable,
// the help line is not shown, the tree card has no empty band above it, and the Move button does the move. The journey uses its
// own names.

const ROOM = "Drag Room";
const BOX = "Drag Box";
const SHELF = "Drag Shelf";

const dialog = (page: Page) => page.getByRole("dialog");
const status = (page: Page) => page.getByRole("status");
const tree = (page: Page) => page.getByRole("region", { name: "Place tree" });
const row = (page: Page, name: string) => tree(page).getByRole("link", { name: new RegExp(`^${name}`) });
const placeCard = (page: Page) => page.locator("section").filter({ has: page.locator("#place-name") });
/** the rows' top edges, whole pixels: a row that moves changes one of them */
const rowsY = async (page: Page) =>
  Promise.all([ROOM, BOX, SHELF].map(async (name) => Math.round((await row(page, name).boundingBox())!.y)));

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

  test("a drag onto the other place opens the window with it chosen, and a cancel leaves the place where it was", async ({ page }) => {
    await page.goto("/locations");
    await row(page, SHELF).dragTo(row(page, BOX));
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page).getByRole("radio", { name: BOX })).toBeChecked();
    await expect(status(page)).toHaveCount(0);
    await dialog(page).getByRole("button", { name: "Cancel" }).click();
    await expect(dialog(page)).toHaveCount(0);
    await page.reload();
    await row(page, SHELF).click();
    await expect(
      placeCard(page)
        .locator("dd")
        .filter({ hasText: `${ROOM} / ${SHELF}` }),
    ).toBeVisible();
  });

  test("while a place is dragged, no row moves: not over an accepting row, not over a refused one, and the tree card lines up with the place card", async ({
    page,
  }) => {
    await page.goto("/locations");
    const card = (await tree(page).boundingBox())!;
    const details = (await placeCard(page).boundingBox())!;
    expect(Math.abs(card.y - details.y)).toBeLessThan(1);

    const before = await rowsY(page);
    const from = (await row(page, SHELF).boundingBox())!;
    const onSelf = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
    await page.mouse.move(onSelf.x, onSelf.y);
    await page.mouse.down();
    // the first steps are over the shelf's own row: a refused target, the reason is shown in the strip
    await page.mouse.move(onSelf.x + 4, onSelf.y + 4, { steps: 4 });
    await expect(status(page)).toContainText("It cannot go there");
    expect(await rowsY(page)).toEqual(before);

    const to = (await row(page, BOX).boundingBox())!;
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
    await expect(status(page)).toHaveCount(0);
    expect(await rowsY(page)).toEqual(before);

    // back over the refused own row and let go there: nothing is opened, nothing moves
    await page.mouse.move(onSelf.x, onSelf.y, { steps: 8 });
    await page.mouse.up();
    await expect(dialog(page)).toHaveCount(0);
    expect(await rowsY(page)).toEqual(before);
    await page.reload();
    await row(page, SHELF).click();
    await expect(
      placeCard(page)
        .locator("dd")
        .filter({ hasText: `${ROOM} / ${SHELF}` }),
    ).toBeVisible();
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

test("at 1024 px the reason of a refusal is whole: the strip does not cut it off, sideways or after two lines", async ({ page }) => {
  // the place is dragged over its own row: the refusal's reason is a long sentence, and the strip must show all of it
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.goto("/locations");
  const from = (await row(page, SHELF).boundingBox())!;
  const onSelf = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
  await page.mouse.move(onSelf.x, onSelf.y);
  await page.mouse.down();
  await page.mouse.move(onSelf.x + 4, onSelf.y + 4, { steps: 4 });
  const strip = status(page);
  await expect(strip).toContainText("It cannot go there");
  const whole = await strip.evaluate((e) => e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1);
  await page.mouse.up();
  expect(whole).toBe(true);
});

test.describe("dragging a place on a touch screen", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 740 } });

  test("the rows are not draggable, the help line is not shown, there is no band above the tree card, and the Move button moves the place to the top level", async ({
    page,
  }) => {
    await page.goto("/locations");
    const coarse = await page.evaluate(() => matchMedia("(pointer: coarse)").matches && !matchMedia("(pointer: fine)").matches);
    expect(coarse).toBe(true);
    await expect(row(page, SHELF)).toHaveJSProperty("draggable", false);
    await expect(page.getByText("Can also be moved by dragging")).toHaveCount(0);
    // the drag wrapper is exactly the tree card: nothing is reserved above or below it
    const card = (await tree(page).boundingBox())!;
    const wrapper = (await tree(page).locator("xpath=..").boundingBox())!;
    expect(Math.abs(wrapper.y - card.y)).toBeLessThan(1);
    expect(Math.abs(wrapper.height - card.height)).toBeLessThan(1);

    await row(page, SHELF).click();
    await page.getByRole("button", { name: "Move", exact: true }).click();
    await dialog(page).getByRole("radio", { name: "Top level" }).check();
    await dialog(page).getByRole("button", { name: "Move", exact: true }).click();
    await expect(status(page)).toHaveText(`Moved: ${SHELF}. Spools affected: 0.`);
  });
});
