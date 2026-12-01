// CLI for the CI steps: prints the coverage and test markdown to stdout. The job summary and the pull request comment both
// take this output. Reads coverage/coverage-summary.json (json-summary reporter), coverage/tests.json (vitest json reporter)
// and coverage-thresholds.json (the floors the vitest config also reads). A missing file is reported, not thrown.
import { readFileSync } from "node:fs";
import { coverageMarkdown } from "./coverage-markdown.mjs";

const read = (path) => JSON.parse(readFileSync(path, "utf8"));

try {
  const summary = read("coverage/coverage-summary.json");
  const thresholds = read("coverage-thresholds.json");
  const raw = read("coverage/tests.json");
  const tests = {
    passed: raw.numPassedTests ?? 0,
    failed: raw.numFailedTests ?? 0,
    skipped: (raw.numPendingTests ?? 0) + (raw.numTodoTests ?? 0),
  };
  process.stdout.write(coverageMarkdown(summary, thresholds, tests));
} catch (err) {
  process.stdout.write(
    `### Coverage report unavailable\n\nThe coverage or test result file was not written: ${err.code ?? err.message}.\n`,
  );
}
