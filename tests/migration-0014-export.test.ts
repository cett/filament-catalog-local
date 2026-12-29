import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, it } from "vitest";
import { closeDb } from "@/db/client";
import { exportJson } from "@/server/export/json-export";
import { createDatabase070 } from "./golden/location-upgrade-fixture";
import { pinJson } from "./golden/db-dump";

// The JSON export of a filled 0.7.0 database is the same before and after the upgrade. The golden was written by the 0.7.0
// code (4e1caac) from the fixture rows; the code of this tree migrates the same rows and must produce the same file.

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "filament-migration-0014-export-"));
afterAll(() => {
  closeDb();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("upgrade from 0.7.0: the export", () => {
  it("is the file 0.7.0 wrote, apart from the time of writing", () => {
    const file = path.join(dir, "old.db");
    createDatabase070(dir, file);
    closeDb();
    process.env.DATABASE_URL = `file:${file}`;
    // the dryers are a key the export has gained since: what is pinned is what 0.7.0 wrote
    const exported = { ...exportJson(), exported_at: "<now>", dryers: undefined };
    pinJson(path.join(import.meta.dirname, "golden"), "location-upgrade-export", exported);
  });
});
