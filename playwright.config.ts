import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

// End-to-end tests: a real browser against the built app on 127.0.0.1, with a database and an upload directory of their own.
// The config is loaded by the runner and again by every worker, so what must be the same in all of them (the port, the data
// directory) is fixed once in the environment of the runner, and the workers inherit it.
process.env.E2E_PORT ??= String(3100 + Math.floor(Math.random() * 800));
process.env.E2E_DATA_DIR ??= fs.mkdtempSync(path.join(os.tmpdir(), "filament-e2e-"));
// the stand-in for the catalogue address (e2e/catalog-stub.mjs): its own port, above the range of the app
process.env.E2E_STUB_PORT ??= String(3900 + Math.floor(Math.random() * 800));

const port = Number(process.env.E2E_PORT);
const dataDir = process.env.E2E_DATA_DIR;
const baseURL = `http://127.0.0.1:${port}`;
const stubPort = Number(process.env.E2E_STUB_PORT);

export default defineConfig({
  testDir: "./e2e",
  // The journeys share one database and run in order: the first one is the first start of an empty app (it picks the language).
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  forbidOnly: !!process.env.CI,
  timeout: 30_000,
  expect: { timeout: 7_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }], ["json", { outputFile: "e2e-results.json" }]] : [["list"]],
  globalTeardown: "./e2e/global-teardown.ts",
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      // the stand-in for the public catalogue: the journeys never reach the real internet
      command: "node e2e/catalog-stub.mjs",
      url: `http://127.0.0.1:${stubPort}/__health`,
      reuseExistingServer: false,
      timeout: 30_000,
      env: { E2E_STUB_PORT: String(stubPort) },
    },
    {
      // a build first, then the production server on the loopback address only
      command: `npm run build && npx next start -H 127.0.0.1 -p ${port}`,
      url: `${baseURL}/api/health`,
      reuseExistingServer: false,
      timeout: 240_000,
      env: {
        DATABASE_URL: `file:${path.join(dataDir, "e2e.db")}`,
        UPLOAD_DIR: path.join(dataDir, "uploads"),
        FILAMENT_CATALOG_SPOOLMANDB_URL: `http://127.0.0.1:${stubPort}/filaments.json`,
      },
    },
  ],
});
