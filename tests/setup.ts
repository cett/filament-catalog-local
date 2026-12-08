import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll } from "vitest";

// Minden tesztfájl saját, ideiglenes SQLite adatbázist kap – a valódi data/ mappához nem nyúlunk.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "filament-catalog-test-"));
process.env.DATABASE_URL = `file:${path.join(dir, "test.db")}`;
process.env.UPLOAD_DIR = path.join(dir, "uploads");

// No test reaches the network: the global fetch rejects. A test that needs a fetch gives its own (vi.stubGlobal, or the injected
// parameter of the catalogue downloader). The one exception is a test of the real fetch against a server it starts itself on
// the loopback (the streaming decode and the manual redirect of the catalogue downloader): it takes the original from here.
(globalThis as { __testRealFetch?: typeof fetch }).__testRealFetch = globalThis.fetch;
globalThis.fetch = (() =>
  Promise.reject(new Error("network access is disabled in the tests: inject a fetch or stub the global one"))) as typeof fetch;

afterAll(async () => {
  const { closeDb } = await import("@/db/client");
  closeDb();
  fs.rmSync(dir, { recursive: true, force: true });
});
