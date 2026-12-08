import { expect, test, type Page } from "@playwright/test";
import { createProfile } from "./helpers";

// Journey 6: the data page. What the app exports is complete and a download, what it imports is added and never doubled, a file
// that cannot be read is refused with a message, a backup is a database file, and removing the demo data leaves the user's own
// profiles. It runs after every other journey that works with the demo data, because it removes the demo data the first journey loaded (the journey after it, the catalogue fill, does not use it).

const EXPORTED = "Journey Export PLA";
const IMPORTED = "Journey Import PETG";
const CSV = `manufacturer,product_name,material_family\nAcme Testfil,${IMPORTED},PETG\n`;

/** The number of profile rows of the catalog table, for "nothing was doubled". */
async function profileRows(page: Page): Promise<number> {
  await page.goto("/catalog?view=table");
  return page.locator("table.tbl tbody tr").count();
}

async function importFile(page: Page, name: string, mimeType: string, content: string | Buffer): Promise<void> {
  await page.goto("/data");
  await page.getByLabel("File to import").setInputFiles({ name, mimeType, buffer: Buffer.from(content) });
  await page.getByRole("button", { name: "Import file" }).click();
}

test.describe.serial("export, import and backup", () => {
  test("a profile of its own to export", async ({ page }) => {
    await createProfile(page, { manufacturer: "Acme Testfil", product: EXPORTED });
  });

  test("the full export is a JSON download that holds the profile", async ({ request }) => {
    const res = await request.get("/api/export?format=json");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("json");
    expect(res.headers()["content-disposition"]).toMatch(/^attachment; filename="[^"]+\.json"$/);
    const body = await res.text();
    expect(() => JSON.parse(body)).not.toThrow();
    expect(body).toContain(EXPORTED);
  });

  test("the profile CSV has a header of field keys and the profile as a row", async ({ request }) => {
    const res = await request.get("/api/export?format=csv-profiles");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-disposition"]).toMatch(/^attachment; filename="[^"]+\.csv"$/);
    const lines = (await res.text()).split(/\r?\n/);
    expect(lines[0]).toContain("manufacturer");
    expect(lines[0]).toContain("product_name");
    expect(lines.filter((l) => l.includes(EXPORTED))).toHaveLength(1);
  });

  test("importing a CSV adds the new profile, and the catalog has it", async ({ page }) => {
    await importFile(page, "profiles.csv", "text/csv", CSV);

    await expect(page.getByRole("status")).toContainText("1 new profiles, 0 purchases, 0 spools; 0 matching skipped");
    await page.goto("/catalog?view=table&q=journey+import");
    await expect(page.locator("table.tbl tbody tr")).toHaveCount(1);
  });

  test("importing the same CSV again adds nothing: the matching profile is skipped, not doubled", async ({ page }) => {
    const before = await profileRows(page);
    await importFile(page, "profiles.csv", "text/csv", CSV);

    await expect(page.getByRole("status")).toContainText("0 new profiles, 0 purchases, 0 spools; 1 matching skipped");
    expect(await profileRows(page)).toBe(before);
  });

  test("importing the own full JSON export again adds nothing, also for a profile with no SKU and no raw material name", async ({
    page,
    request,
  }) => {
    // EXPORTED was created in the form: no SKU, no raw material name (the shape that used to be doubled)
    const full = await (await request.get("/api/export?format=json")).text();
    const before = await profileRows(page);
    await importFile(page, "full-export.json", "application/json", full);

    await expect(page.getByRole("status")).toContainText(/^0 new profiles, 0 purchases, 0 spools; \d+ matching skipped/);
    expect(await profileRows(page)).toBe(before);
  });

  test("a row the import is unsure about is skipped and named, not created", async ({ page, request }) => {
    // a stored profile WITH a raw material name; the file carries the same profile WITHOUT one: the one case that stays uncertain
    const RAW = "Journey Raw PLA";
    await importFile(
      page,
      "raw.csv",
      "text/csv",
      `manufacturer,product_name,material_family,material_name_raw\nAcme Testfil,${RAW},PLA,PLA\n`,
    );
    await expect(page.getByRole("status")).toContainText("1 new profiles");

    const doc = JSON.parse(await (await request.get("/api/export?format=json")).text());
    doc.profiles = doc.profiles.filter((p: { fields: { product_name: string } }) => p.fields.product_name === RAW);
    delete doc.profiles[0].fields.material_name_raw;
    doc.purchases = [];
    doc.spools = [];
    const before = await profileRows(page);
    await importFile(page, "unsure.json", "application/json", JSON.stringify(doc));

    await expect(page.getByRole("status")).toContainText(
      `0 new profiles, 0 purchases, 0 spools; 0 matching skipped. 1 uncertain skipped (not sure whether a stored profile is the same): ${RAW}`,
    );
    expect(await profileRows(page)).toBe(before);
  });

  test("a file that is not JSON is refused with a message and nothing is added", async ({ page }) => {
    const before = await profileRows(page);
    await importFile(page, "broken.json", "application/json", "{ this is not json");

    await expect(page.getByRole("alert").filter({ hasText: "The file can't be read" })).toBeVisible();
    expect(await profileRows(page)).toBe(before);
  });

  test("the backup is a database file", async ({ request }) => {
    const res = await request.get("/api/backup");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-disposition"]).toMatch(/^attachment; filename="filament-catalog-backup-[^"]+\.db"$/);
    const bytes = await res.body();
    expect(bytes.subarray(0, 15).toString("latin1")).toBe("SQLite format 3");
  });

  test("removing the demo data takes the DEMO items and leaves the user's own profiles", async ({ page }) => {
    await page.goto("/data");
    await page.getByRole("button", { name: "Remove demo data" }).click();

    await expect(page.getByRole("status")).toContainText("Demo data removed");
    await page.goto("/catalog?view=table");
    const body = page.locator("table.tbl tbody");
    await expect(body).not.toContainText("DEMO ");
    await expect(body).toContainText(EXPORTED);
    await expect(body).toContainText(IMPORTED);
  });
});
