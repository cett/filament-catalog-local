// Pin of the OUTPUT side of src/server/export.ts (exportJson, exportProfilesCsv, exportSpoolsCsv, parseCsv), written on the
// code BEFORE the file is split into a folder. Written once by UPDATE_GOLDEN=1 and never edited. The input side (the CSV and
// JSON imports and the round trip) is pinned in export-input-pin.test.ts.
//
// Fixture: export-fixture.ts (a rich, an alt, a minimal and a demo profile; purchases, spools with every event kind; the
// awkward-character texts, a value of 0, a stored empty string). The clock is fixed with vi.setSystemTime so `exported_at`
// is a known value; SQL default timestamps (created_at, updated_at of the profiles) are rewritten to "<sql-now>" (db-dump.ts).
// TZ is UTC.
//
// Goldens: export-json-en / export-json-hu (the whole document in both languages: only `units.unit_price` differs),
// export-csv (both CSV texts byte for byte, JSON-escaped so the BOM, the CRLF and every quote are visible), export-parse-csv
// (a table of direct cells of parseCsv).
//
// Branches NOT reachable by data: none left out on purpose; every line of exportJson, the two CSV exports and parseCsv is reached
// by these cells (the v8 figures are in the commit message).
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DEFAULT_LOCALE, tFor } from "@/i18n/core";
import { exportJson, exportProfilesCsv, exportSpoolsCsv, parseCsv } from "@/server/export";
import { FIXED_CLOCK, maskRow, pinJson } from "./db-dump";
import { buildExportFixture } from "./export-fixture";

process.env.TZ = "UTC";
const GOLDEN_DIR = import.meta.dirname;

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(FIXED_CLOCK));
});
afterAll(() => vi.useRealTimers());

/** The export document with the SQL-default timestamps of the profiles rewritten (they come from SQLite's own clock). */
function maskDoc(doc: ReturnType<typeof exportJson>) {
  return { ...doc, profiles: doc.profiles.map((p) => ({ ...p, ...maskRow({ created_at: p.created_at, updated_at: p.updated_at }) })) };
}

describe("export output", () => {
  it("exportJson, both languages", () => {
    buildExportFixture();
    const en = maskDoc(exportJson(tFor("en")));
    const hu = maskDoc(exportJson(tFor("hu")));
    expect(en.exported_at).toBe(FIXED_CLOCK);
    expect(en.units.unit_price).not.toBe(hu.units.unit_price);
    pinJson(GOLDEN_DIR, "export-json-en", en);
    pinJson(GOLDEN_DIR, "export-json-hu", hu);
    // without an argument the document is the one of the default locale
    expect(maskDoc(exportJson())).toEqual(maskDoc(exportJson(tFor(DEFAULT_LOCALE))));
  });

  it("the two CSV exports, byte for byte", () => {
    const profiles = exportProfilesCsv();
    const spools = exportSpoolsCsv();
    expect(profiles.startsWith("﻿")).toBe(true);
    expect(profiles.endsWith("\r\n")).toBe(true);
    pinJson(GOLDEN_DIR, "export-csv", { profiles, spools });
  });

  it("parseCsv: direct cells", () => {
    const cases: Record<string, string> = {
      "empty file": "",
      "only a newline": "\n",
      "bom and one row": "﻿a,b\n1,2",
      "crlf lines": "a,b\r\n1,2\r\n3,4\r\n",
      "lone cr as a line end": "a,b\r1,2",
      "trailing newline adds no row": "a,b\n1,2\n",
      "no trailing newline": "a,b\n1,2",
      "quoted newline and comma": 'a,b\n"x\ny, z",2',
      "doubled quote": 'a,b\n"say ""hi""",2',
      "quote closing at the end": 'a,b\n"x"',
      "semicolon separator": "a;b;c\n1;2;3",
      "more semicolons than commas": "a;b,c;d\n1;2,3;4",
      "equal counts pick the comma": "a;b,c\n1;2,3",
      "comma in a semicolon file stays in the cell": "a;b\n1,5;2",
      "blank lines are skipped": "a,b\n\n1,2\n,\n3,4",
      "a row of only empty cells is skipped": "a,b\n,\n1,2",
      "an empty cell between values is kept": "a,b,c\n1,,3",
      "last row without cells after a separator": "a,b\n1,",
      "unterminated quote runs to the end": 'a,b\n"x,y\n1',
      "bom only": "﻿",
    };
    pinJson(GOLDEN_DIR, "export-parse-csv", Object.fromEntries(Object.entries(cases).map(([k, v]) => [k, parseCsv(v)])));
  });
});
