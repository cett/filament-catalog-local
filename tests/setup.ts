import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isMainThread } from "node:worker_threads";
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

// In a worker THREAD process.env is a copy: `process.env.TZ = "America/Los_Angeles"` would change nothing about the zone of the
// process, and a test that relies on it would pass or fail in UTC without a word. So a change of TZ to another zone throws here,
// at the line that makes it. The fix is to list the file in ZONE_SWITCHING_FILES of vitest.config.mts (it then runs in a forked
// process, where the switch works). Setting the zone the run already has (the `process.env.TZ = "UTC"` at the top of many files) is fine.
if (!isMainThread) {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const sameZone = (value: string) => new Intl.DateTimeFormat("en", { timeZone: value }).resolvedOptions().timeZone === zone;
  process.env = new Proxy(process.env, {
    set(env, key, value) {
      if (key === "TZ" && !sameZone(String(value))) {
        throw new Error(
          `process.env.TZ = "${String(value)}" in a worker thread does not change the zone (it stays ${zone}): list this file in ZONE_SWITCHING_FILES in vitest.config.mts, so that it runs in a forked process`,
        );
      }
      env[key as string] = String(value);
      return true;
    },
  });
}

// The component tests (jsdom files) wait for an async query with findBy*/waitFor, whose default limit is 1 s. When test files run in
// parallel with coverage on a 4 vCPU runner, a role query on a large form took longer than that: "Unable to find role=alert" in
// tests/ui-profile-form.test.tsx and tests/form-errors-markup.test.tsx (2 of 3 CI runs at 4 workers; 4 of 12 local runs of the three
// jsdom files with the CPU kept busy, 0 of 20 with this limit). A longer limit costs nothing when the element is there (the query
// returns as soon as it is found); only a test that really fails waits longer. Only the jsdom files load the library here.
if (typeof document !== "undefined") {
  const { configure } = await import("@testing-library/dom");
  configure({ asyncUtilTimeout: 5000 });
}

afterAll(async () => {
  const { closeDb } = await import("@/db/client");
  closeDb();
  fs.rmSync(dir, { recursive: true, force: true });
});
