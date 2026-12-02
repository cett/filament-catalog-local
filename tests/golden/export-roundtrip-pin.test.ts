// Pin of the round trip of src/server/export.ts, written on the code BEFORE the file is split into a folder. Written once by
// UPDATE_GOLDEN=1 and never edited. exportJson -> wipe the database -> importJsonExport -> exportJson again.
//
// MASK: `exported_at` is the fixed clock in both documents (vi.setSystemTime); `created_at` and `updated_at` of the profiles are
// SQL default timestamps and are rewritten to "<sql-now>" (db-dump.ts). Nothing else is masked: the ids restart at 1 after the
// wipe (sqlite_sequence is cleared), so refs, codes and ids are comparable as they are. What the import does NOT carry over
// is listed by path in the golden "export-roundtrip" (an empty list would mean a lossless round trip): the golden is the pin of
// both the import report and that list, so a change in what the import keeps or drops turns it red.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getSqlite } from "@/db/client";
import { exportJson, importJsonExport } from "@/server/export";
import { FIXED_CLOCK, maskRow, pinJson } from "./db-dump";
import { buildExportFixture } from "./export-fixture";

process.env.TZ = "UTC";
const GOLDEN_DIR = import.meta.dirname;

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(FIXED_CLOCK));
});
afterAll(() => vi.useRealTimers());

type Doc = ReturnType<typeof exportJson>;
const mask = (doc: Doc): Doc => ({
  ...doc,
  profiles: doc.profiles.map((p) => ({ ...p, ...maskRow({ created_at: p.created_at, updated_at: p.updated_at }) })),
});

/** Paths at which two JSON values differ, with both values: `a.b[2].c: 1 != 2`. Arrays of different length report the length. */
function diff(a: unknown, b: unknown, at = "$"): string[] {
  if (JSON.stringify(a) === JSON.stringify(b)) return [];
  if (Array.isArray(a) && Array.isArray(b)) {
    const out = a.length !== b.length ? [`${at}.length: ${a.length} != ${b.length}`] : [];
    for (let i = 0; i < Math.min(a.length, b.length); i++) out.push(...diff(a[i], b[i], `${at}[${i}]`));
    return out;
  }
  if (a && b && typeof a === "object" && typeof b === "object") {
    const ka = Object.keys(a as object);
    const kb = Object.keys(b as object);
    return [...new Set([...ka, ...kb])].flatMap((k) =>
      diff((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${at}.${k}`),
    );
  }
  return [`${at}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`];
}

/** Every user table emptied and the id counters reset, the way a fresh database is. */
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

describe("export, wipe, import, export", () => {
  it("brings back the data and names exactly what it does not", () => {
    buildExportFixture();
    const before = mask(exportJson());
    wipe();
    expect(exportJson().profiles).toHaveLength(0);
    const report = importJsonExport(JSON.parse(JSON.stringify(before)));
    const after = mask(exportJson());
    pinJson(GOLDEN_DIR, "export-roundtrip", { report, differences: diff(before, after), after });
    expect(report.errors).toEqual([]);
    expect(report.created).toBe(before.profiles.length);
  });
});
