import { defineConfig } from "vitest/config";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    environment: "node",
    // component tests are .tsx and opt into jsdom per file with `// @vitest-environment jsdom`; the rest stays on node
    include: ["tests/**/*.test.{ts,tsx}"],
    setupFiles: ["tests/setup.ts"],
    pool: "forks",
    // Test files run in parallel, one forked process per file as before. Every file has its own temp directory and SQLite database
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
