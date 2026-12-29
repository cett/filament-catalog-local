import { expect, test, type Locator, type Page } from "@playwright/test";
import { createProfile } from "./helpers";

// Journey 26: the place picker of the spool form and the purchase form, in a real browser. What only a browser shows: Enter in
// the picker does not send the surrounding form, a place made on the spot empties nothing, the fields reset after a save the way
// the rest of the form does, and at phone width nothing scrolls sideways. The journey uses its own names.

const ROOM = "Picker Room";
// 60 characters without a space: the longest name there is, and the hardest one to fit on a phone
const LONG = "P".repeat(60);

let filament = "";

const status = (page: Page) => page.getByRole("status");
const addForm = (page: Page) => page.locator("form").filter({ has: page.getByRole("button", { name: "Add spool" }) });
const editForm = (page: Page) => page.locator("form").filter({ has: page.getByRole("button", { name: "Save spool" }) });
const picker = (form: Locator) => form.getByRole("button", { name: /^Location/ }).first();
const search = (form: Locator) => form.getByRole("combobox", { name: "Search the places" });
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Makes a place through the open picker: the name is typed and Enter is pressed. */
async function newPlace(form: Locator, name: string, parent: string) {
  await form.getByRole("button", { name: "+ New place…" }).click();
  await form.getByRole("textbox", { name: "Name", exact: true }).fill(name);
  await form.getByRole("combobox", { name: "Parent" }).selectOption({ label: parent });
  await form.getByRole("textbox", { name: "Name", exact: true }).press("Enter");
}

test.describe.serial("place picker", () => {
  test("a first place, and a spool put into it with the keyboard", async ({ page }) => {
    await page.goto("/locations");
    await page.getByRole("button", { name: /^\+ (First place|New top-level place)$/ }).click();
    await page.getByRole("dialog").locator('input[name="name"]').fill(ROOM);
    await page.getByRole("dialog").getByRole("button", { name: "Create" }).click();
    await expect(status(page)).toHaveText(`Created: ${ROOM}`);

    await createProfile(page, { manufacturer: "Acme Testfil", product: "Journey Picker PLA" });
    filament = new URL(page.url()).pathname;
    await page.getByText("Add spool without a purchase").click();
    const add = addForm(page);
    await expect(picker(add)).toContainText("No place set");
    await picker(add).press("ArrowDown");
    await expect(search(add)).toBeFocused();
    await search(add).fill("picker room");
    await search(add).press("Enter");
    // picked, and the form is not sent: the picker has the focus back and no spool was added
    await expect(picker(add)).toContainText(ROOM);
    await expect(picker(add)).toBeFocused();
    await expect(page.getByText("Spool added")).toHaveCount(0);

    await add.getByRole("button", { name: "Add spool" }).click();
    await expect(page.getByText("Spool added")).toBeVisible();
    // the form starts over after the save, the picker with it
    await page.getByText("Add spool without a purchase").click();
    await expect(picker(addForm(page))).toContainText("No place set");
    await page.getByText("Add spool without a purchase").click();
    await page.getByText("Edit spool data").click();
    await expect(picker(editForm(page))).toContainText(ROOM);
  });

  test("a place made on the spot is picked, and nothing typed in the form is lost or sent", async ({ page }) => {
    await page.goto(filament);
    await page.getByText("Edit spool data").click();
    const edit = editForm(page);
    await edit.getByLabel("Note").fill("typed before the new place");
    await picker(edit).click();
    await newPlace(edit, "Picker Shelf", ROOM);

    await expect(picker(edit)).toContainText(`${ROOM} / Picker Shelf`);
    await expect(search(edit)).toHaveCount(0);
    await expect(edit.getByLabel("Note")).toHaveValue("typed before the new place");
    await expect(page.getByText("Spool updated")).toHaveCount(0);

    await edit.getByRole("button", { name: "Save spool" }).click();
    await expect(page.getByText("Spool updated")).toBeVisible();
    await page.reload();
    await page.getByText("Edit spool data").click();
    await expect(picker(editForm(page))).toContainText(`${ROOM} / Picker Shelf`);
    await expect(editForm(page).getByLabel("Note")).toHaveValue("typed before the new place");

    // "no place" clears it, and the save keeps it cleared
    await picker(editForm(page)).click();
    await editForm(page).getByRole("button", { name: "No place" }).click();
    await editForm(page).getByRole("button", { name: "Save spool" }).click();
    await expect(page.getByText("Spool updated")).toBeVisible();
    await page.reload();
    await page.getByText("Edit spool data").click();
    await expect(picker(editForm(page))).toContainText("No place set");
  });

  test("a new purchase starts with the place used last and keeps what is typed while a place is made", async ({ page }) => {
    await page.goto("/purchases/new");
    const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Record purchase" }) });
    // the newest move: the edit above took the spool out of its place, so the shelf it was in last still counts
    await expect(picker(form)).toContainText(`${ROOM} / Picker Shelf`);
    await expect(form.getByText("used last")).toBeVisible();

    await form.getByLabel("Seller / shop").fill("Picker Shop");
    await picker(form).click();
    await newPlace(form, "Picker Box", `${ROOM} / Picker Shelf`);
    await expect(picker(form)).toContainText(`${ROOM} / Picker Shelf / Picker Box`);
    await expect(form.getByText("used last")).toHaveCount(0);
    await expect(form.getByLabel("Seller / shop")).toHaveValue("Picker Shop");
    await expect(page).toHaveURL(/\/purchases\/new$/);

    const product = form.getByLabel("Filament (material profile)");
    await product.selectOption((await product.locator("option", { hasText: "Journey Picker PLA" }).getAttribute("value"))!);
    await form.getByRole("button", { name: "Record purchase" }).click();
    await expect(page).toHaveURL(/\/purchases\?ok=/);

    await page.goto("/locations");
    await page
      .getByRole("region", { name: "Place tree" })
      .getByRole("link", { name: /^Picker Box/ })
      .click();
    await expect(page.getByRole("heading", { level: 2, name: "Picker Box" })).toBeVisible();
    await expect(page.locator("table.tbl tbody tr")).toHaveCount(1);
  });

  test("on a phone neither form scrolls sideways, with the longest name open in the picker", async ({ page }) => {
    // a filament without a purchase: the purchase table of the filament page is wider than a phone on its own
    await createProfile(page, { manufacturer: "Acme Testfil", product: "Journey Phone PLA" });
    await page.setViewportSize({ width: 390, height: 800 });
    expect(await sideways(page)).toBe(0);
    await page.getByText("Add spool without a purchase").click();
    const add = addForm(page);
    await picker(add).click();
    await newPlace(add, LONG, `${ROOM} / Picker Shelf`);
    await expect(picker(add)).toContainText(LONG);
    expect(await sideways(page)).toBe(0);
    await picker(add).click();
    await add.getByRole("button", { name: "+ New place…" }).click();
    await expect(add.getByRole("combobox", { name: "Parent" })).toBeVisible();
    expect(await sideways(page)).toBe(0);

    await page.goto("/purchases/new");
    const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Record purchase" }) });
    await picker(form).click();
    await form.getByRole("option", { name: new RegExp(LONG) }).click();
    await expect(picker(form)).toContainText(LONG);
    expect(await sideways(page)).toBe(0);
    await picker(form).click();
    await form.getByRole("button", { name: "+ New place…" }).click();
    expect(await sideways(page)).toBe(0);
  });
});
