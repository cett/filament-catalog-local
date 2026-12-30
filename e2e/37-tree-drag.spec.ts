import { expect, test, type Page } from "@playwright/test";

// Journey 37: dragging a place in the Locations tree. On a desktop a drag onto another place opens the Move window with that place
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

/** Presses on the place's own row, near its left edge, and drags it sideways inside the row: the drag starts with the pointer 30 px
 * from the press, which is well past the drag threshold of any browser (Chromium starts a drag at about 3 px on macOS, and the
 * threshold on Linux is not measured here). The move stays in the row's width, so it is never over another row. Returns the point
 * the pointer stopped at; the drag has started when the strip shows, which the caller waits for. */
async function pressAndDragOwnRow(page: Page, name: string): Promise<{ x: number; y: number }> {
  const from = (await row(page, name).boundingBox())!;
  expect(from.width).toBeGreaterThan(60);
  const start = { x: from.x + 12, y: from.y + from.height / 2 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  const end = { x: start.x + 30, y: start.y };
  await page.mouse.move(end.x, end.y, { steps: 6 });
  return end;
}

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
    // the row's page replaces the one of the place shown before: its button is clicked only once that place is the one shown
    await expect(page.locator("#place-name")).toHaveText(ROOM);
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
    // the first steps are over the shelf's own row: a refused target, the reason is shown in the strip (this waits for the drag to start)
    await pressAndDragOwnRow(page, SHELF);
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
  await pressAndDragOwnRow(page, SHELF);
  const strip = status(page);
  await expect(strip).toContainText("It cannot go there");
  const whole = await strip.evaluate((e) => e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1);
  await page.mouse.up();
  expect(whole).toBe(true);
});

// The card of the selected place carries the label buttons and, once a dryer is bound, its badge and drying link. With all of
// them there, at a two-column and at a one-column width, a drag still moves no row.
test.describe.serial("dragging beside the label buttons and the drying link", () => {
  const DRYER = "Drag Journey Dryer With A Long Model Name";
  const UNIT = "Drag Unit";
  const TRAY = "Drag Tray";

  test("a dryer is bound to a place with a place in it", async ({ page }) => {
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
    await expect(page.locator(`input[name="name"][value="${DRYER}"]`)).toHaveCount(1);

    await page.goto("/locations");
    await page.getByRole("button", { name: /^\+ (First place|New top-level place)$/ }).click();
    await dialog(page).locator('input[name="name"]').fill(UNIT);
    await dialog(page).locator('select[name="dryerId"]').selectOption({ label: DRYER });
    await dialog(page).getByRole("button", { name: "Create" }).click();
    await expect(status(page)).toHaveText(`Created: ${UNIT}`);
    await row(page, UNIT).click();
    await page.getByRole("button", { name: "+ New place here" }).click();
    await dialog(page).locator('input[name="name"]').fill(TRAY);
    await dialog(page).getByRole("button", { name: "Create" }).click();
    await expect(status(page)).toHaveText(`Created: ${UNIT} / ${TRAY}`);
  });

  // The drag events are sent by hand, so the state in the middle of a drag can be held still and measured; the real mouse drag
  // follows with dragTo. Stepping the mouse through the tree lost its drag events in this arrangement of rows.
  for (const width of [1024, 375]) {
    test(`at ${width} px no row moves while a place is dragged, and a drop opens the window`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/locations");
      await row(page, UNIT).click();
      await expect(page.getByRole("heading", { level: 2, name: UNIT })).toBeVisible();
      await expect(placeCard(page).getByRole("link", { name: "Label", exact: true })).toBeVisible();
      await expect(placeCard(page).getByRole("link", { name: "Labels with the places below" })).toBeVisible();
      await expect(placeCard(page).getByRole("link", { name: "Dry", exact: true })).toBeVisible();

      await row(page, TRAY).scrollIntoViewIfNeeded();
      const ys = () => Promise.all([UNIT, TRAY, BOX].map(async (n) => Math.round((await row(page, n).boundingBox())!.y)));
      const before = await ys();
      const dataTransfer = await page.evaluateHandle(() => new DataTransfer());
      await row(page, TRAY).dispatchEvent("dragstart", { dataTransfer });
      // over its own row: refused, and the whole reason is in the strip
      await row(page, TRAY).dispatchEvent("dragover", { dataTransfer });
      await expect(status(page)).toContainText("It cannot go there");
      expect(await status(page).evaluate((e) => e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1)).toBe(true);
      expect(await ys()).toEqual(before);
      // over a place that takes it
      await row(page, BOX).dispatchEvent("dragover", { dataTransfer });
      await expect(status(page)).toHaveCount(0);
      expect(await ys()).toEqual(before);
      await row(page, TRAY).dispatchEvent("dragend", { dataTransfer });
      expect(await ys()).toEqual(before);

      await row(page, TRAY).dragTo(row(page, BOX));
      await expect(dialog(page).getByRole("radio", { name: BOX })).toBeChecked();
      await dialog(page).getByRole("button", { name: "Cancel" }).click();
      await expect(dialog(page)).toHaveCount(0);
      expect(await ys()).toEqual(before);
    });
  }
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
