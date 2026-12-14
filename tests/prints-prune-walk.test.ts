// A source walk over src/: every file that deletes spools, spool events or purchases (a query-builder delete or raw SQL) must also call
// pruneEmptyPrints. The prints table has no trigger (drizzle-kit rebuilds of a table drop triggers silently), so the prune call is the only
// thing that removes a print whose last event is gone. A new delete site without the prune fails this cell. The scan reads the text of
// each file, so a site that is only a comment is not counted by accident: the delete pattern needs the `.delete(` call form.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(__dirname, "../src");
const DELETE_CALL = /\.delete\(\s*(?:S|schema)\.(?:spools|spoolEvents|purchases)\b/;
const RAW_DELETE = /delete\s+from\s+[`"]?(?:spools|spool_events|purchases)\b/i;
const PRUNE_CALL = /pruneEmptyPrints\(/;

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    return /\.(ts|tsx)$/.test(entry.name) ? [full] : [];
  });
}

const files = walk(SRC);
const deleting = files.filter((f) => {
  const text = fs.readFileSync(f, "utf8");
  return DELETE_CALL.test(text) || RAW_DELETE.test(text);
});
const rel = (f: string) => path.relative(SRC, f);

describe("the prints prune is wired to every delete of spools, spool events or purchases", () => {
  it("the walk finds the known delete sites (a broken pattern would pass the next cell by finding nothing)", () => {
    const names = deleting.map(rel).sort();
    expect(names).toEqual(
      expect.arrayContaining([
        path.join("server", "demo", "index.ts"),
        path.join("server", "stock", "purchases.ts"),
        path.join("server", "stock", "spool-event-update.ts"),
        path.join("server", "stock", "spools.ts"),
      ]),
    );
  });

  for (const f of deleting) {
    it(`${rel(f)} calls pruneEmptyPrints after its delete`, () => {
      const text = fs.readFileSync(f, "utf8");
      expect(PRUNE_CALL.test(text), `${rel(f)} deletes spools/events/purchases without pruneEmptyPrints`).toBe(true);
    });
  }
});
