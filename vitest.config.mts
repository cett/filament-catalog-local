import { configDefaults, defineConfig } from "vitest/config";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

// The zone of the whole run is UTC, as on the CI runner, whatever the zone of the machine. Many tests pin their pages to UTC with
// `process.env.TZ = "UTC"` at the top of the file; in a worker THREAD that line changes only the thread's copy of the environment,
// not the zone of the process (Node applies TZ from the main thread), so the zone has to be set here, before any worker starts.
process.env.TZ = "UTC";

// The files that switch the zone while they run (they test the local-day logic in several zones). A zone switch inside a worker
// thread does nothing, so they stay on forked processes, in a project of their own.
const ZONE_SWITCHING_FILES = ["tests/drying.test.ts", "tests/today-local-day.test.ts"];

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    environment: "node",
    // component tests are .tsx and opt into jsdom per file with `// @vitest-environment jsdom`; the rest stays on node
    setupFiles: ["tests/setup.ts"],
    pool: "threads",
    projects: [
      {
        extends: true,
        test: { name: "threads", include: ["tests/**/*.test.{ts,tsx}"], exclude: [...configDefaults.exclude, ...ZONE_SWITCHING_FILES] },
      },
      { extends: true, test: { name: "zones", pool: "forks", include: ZONE_SWITCHING_FILES } },
    ],
    // Test files run in parallel, one worker per file as before. Every file has its own temp directory and SQLite database
    // (tests/setup.ts) and the servers a test starts listen on port 0, so the files share no state. One CPU is left free: on the
    // 4 vCPU CI runner 3 workers took a median of 121 s (12 runs), 4 workers 127 s (12 runs), one at a time 248 s (12 runs).
    fileParallelism: true,
    maxWorkers: Math.max(1, os.availableParallelism() - 1),
    // the property test in tests/fit.test.ts runs close to the 5 s default under coverage instrumentation on a loaded runner
    testTimeout: 20000,
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary", "lcov"],
      // v8 counts only the files a test imports unless `include` is set, so the denominator is named here: the code of
      // src/ and scripts/. The Windows launcher and its packaging script are out by the owner's decision (not changed,
      // not formatted, not measured): they cannot be run on this machine.
      include: ["src/**", "scripts/**"],
      exclude: [
        "**/*.d.ts",
        "**/*.json",
        "scripts/win/**/*.bat",
        "scripts/win/**/*.txt",
        "scripts/win/launcher.cjs",
        "scripts/package-win.mjs",
        // shell scripts, not JavaScript: tests/docker-update-script.test.ts runs the update script for real, the smoke script
        // needs Docker and runs in .github/workflows/docker.yml
        "scripts/docker-*.sh",
      ],
      // the floors live in coverage-thresholds.json: the values measured on this denominator, rounded down and capped at 80
      thresholds: JSON.parse(readFileSync(path.resolve(import.meta.dirname, "coverage-thresholds.json"), "utf8")),
    },
  },
});
