// Pure functions: the coverage summary (coverage/coverage-summary.json, json-summary reporter) and the test counts become
// the markdown of the CI job summary and of the pull request comment. No file or network access here: the caller passes in a
// `read` function (the CLI passes one that reads files), so the functions are unit-tested on their own
// (tests/coverage-markdown.test.ts).

export const COVERAGE_MARKER = "<!-- ci-coverage-report -->";

const METRICS = [
  ["statements", "Statements"],
  ["branches", "Branches"],
  ["functions", "Functions"],
  ["lines", "Lines"],
];

function pct(metric) {
  return metric && typeof metric.pct === "number" ? metric.pct : null;
}

/** The checks did not succeed: a result is given and it is not "success" (a failure, a cancelled or a skipped run). */
function checksFailed(checks) {
  return typeof checks === "string" && checks !== "" && checks !== "success";
}

/**
 * The key of a file in the json-summary is an absolute path of the runner (`/home/runner/work/<repo>/<repo>/src/a.ts`). In a
 * table it reads better relative to the repository: the root is cut off, a path outside the root is left as it is. Both
 * separators are accepted, and the result always uses "/".
 */
export function repoRelative(name, root) {
  const file = String(name).replaceAll("\\", "/");
  if (!root) return file;
  const base = String(root).replaceAll("\\", "/").replace(/\/+$/, "");
  return base && file.startsWith(base + "/") ? file.slice(base.length + 1) : file;
}

/**
 * @param {{ total: Record<string, { pct: number }>, [file: string]: unknown }} summary  the json-summary file
 * @param {{ statements: number, branches: number, functions: number, lines: number }} thresholds  the floors
 * @param {{ passed: number, failed: number, skipped: number }} tests  the test counts of the run
 * @param {{ lowest?: number, root?: string, checks?: string }} [options]  how many files to list, the least covered first
 *   (default 5); the repository root the file names are made relative to; the result of the checks job
 * @returns {string}
 */
export function coverageMarkdown(summary, thresholds, tests, options = {}) {
  const lowest = options.lowest ?? 5;
  const failedTests = tests.failed > 0;
  const failedChecks = checksFailed(options.checks);
  const title = failedTests ? "Tests failed" : failedChecks ? "Checks failed" : "Tests passed";
  const lines = [COVERAGE_MARKER, "", `### ${title}`, ""];
  lines.push(`Passed ${tests.passed}, failed ${tests.failed}, skipped ${tests.skipped}.`, "");
  if (failedChecks) lines.push(`The checks did not succeed (result: ${options.checks}).`, "");
  lines.push("| Metric | Coverage | Floor | Result |", "| --- | ---: | ---: | --- |");
  for (const [key, label] of METRICS) {
    const value = pct(summary.total?.[key]);
    const floor = thresholds[key];
    const ok = value !== null && value >= floor;
    lines.push(`| ${label} | ${value === null ? "n/a" : value.toFixed(2) + "%"} | ${floor}% | ${ok ? "ok" : "below floor"} |`);
  }
  const files = Object.entries(summary)
    .filter(([name]) => name !== "total")
    .map(([name, m]) => ({ name: repoRelative(name, options.root), lines: pct(m?.lines) }))
    .filter((f) => f.lines !== null)
    .sort((a, b) => a.lines - b.lines || a.name.localeCompare(b.name))
    .slice(0, lowest);
  if (files.length) {
    lines.push("", `Least covered files (lines):`, "");
    lines.push("| File | Lines |", "| --- | ---: |");
    for (const f of files) lines.push(`| ${f.name} | ${f.lines.toFixed(2)}% |`);
  }
  return lines.join("\n") + "\n";
}

/**
 * The comment when there is no coverage to show: the files of the run are missing (the checks failed before the tests wrote
 * them, or the artifact was not uploaded). It carries the marker, so it REPLACES the comment of an earlier run: no coverage
 * number of another commit is left standing next to a red head.
 */
export function unavailableMarkdown(reason, checks, tests = null) {
  const lines = [COVERAGE_MARKER, "", `### ${checksFailed(checks) ? "Checks failed, no coverage" : "Coverage report unavailable"}`, ""];
  if (checksFailed(checks)) {
    lines.push(`The checks did not succeed (result: ${checks}), so there is no coverage for this commit.`);
    lines.push("Any coverage number shown here before belongs to an earlier run and no longer applies.", "");
  }
  if (tests) lines.push(`Passed ${tests.passed}, failed ${tests.failed}, skipped ${tests.skipped}.`, "");
  lines.push(`The coverage or test result file was not written: ${reason}.`);
  return lines.join("\n") + "\n";
}

/**
 * The whole report of a run, from its files. `read(path)` returns the parsed JSON of a file and throws when it cannot (a missing
 * file: `err.code`). A missing or unreadable file is reported, never thrown.
 * @param {(path: string) => any} read
 * @param {{ checks?: string, root?: string }} [options]  the result of the checks job; the repository root
 */
export function reportMarkdown(read, options = {}) {
  const reason = (err) => err?.code ?? err?.message ?? String(err);
  let tests = null;
  try {
    const raw = read("coverage/tests.json");
    tests = {
      passed: raw.numPassedTests ?? 0,
      failed: raw.numFailedTests ?? 0,
      skipped: (raw.numPendingTests ?? 0) + (raw.numTodoTests ?? 0),
    };
  } catch (err) {
    return unavailableMarkdown(reason(err), options.checks);
  }
  try {
    const summary = read("coverage/coverage-summary.json");
    const thresholds = read("coverage-thresholds.json");
    return coverageMarkdown(summary, thresholds, tests, options);
  } catch (err) {
    // the tests are known, the coverage is not (a failed run does not write it by default)
    return unavailableMarkdown(reason(err), options.checks, tests);
  }
}
