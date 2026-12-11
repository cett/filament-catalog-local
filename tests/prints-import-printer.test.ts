import { describe, expect, it } from "vitest";
import { getDb, getSqlite, schema } from "@/db/client";
import { exportJson, importJsonExport } from "@/server/export";
import { buildExportFixture } from "./golden/export-fixture";

// The printer of an imported print (issue #73, slice 3, review C2): the export carries the printer by its name. A name this
// database does not have comes back as no printer, with no error, and the print itself is still imported.

function wipe() {
  const sqlite = getSqlite();
  const names = (
    sqlite
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'search_index_%' AND name NOT LIKE '%drizzle%'",
      )
      .all() as { name: string }[]
  ).map((r) => r.name);
  sqlite.pragma("foreign_keys = OFF");
  for (const n of names) sqlite.prepare(`DELETE FROM "${n}"`).run();
  sqlite.prepare("DELETE FROM sqlite_sequence").run();
  sqlite.pragma("foreign_keys = ON");
}

describe("the import of a print that names a printer this database does not have", () => {
  it("the print comes back without a printer, and the import reports no error", () => {
    buildExportFixture();
    const printerId = getDb()
      .insert(schema.printerProfiles)
      .values({ name: "Import-gep", active: true })
      .returning({ id: schema.printerProfiles.id })
      .get().id;
    getDb().update(schema.prints).set({ printerProfileId: printerId }).run();

    const doc = JSON.parse(JSON.stringify(exportJson())) as { prints: { name: string | null; printer?: string | null }[] };
    const name = doc.prints[0]?.name ?? "";
    expect(name).not.toBe("");
    doc.prints[0] = { ...doc.prints[0], printer: "Nincs ilyen nyomtato" } as (typeof doc.prints)[number];

    wipe();
    const report = importJsonExport(doc as Parameters<typeof importJsonExport>[0]);
    expect(report.errors).toEqual([]);

    const row = getSqlite().prepare("SELECT printer_profile_id AS p FROM prints WHERE name = ?").get(name) as
      { p: number | null } | undefined;
    expect(row).toBeDefined();
    expect(row?.p).toBeNull();
  });
});
