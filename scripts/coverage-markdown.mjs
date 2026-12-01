// Pure function: the coverage summary (coverage/coverage-summary.json, json-summary reporter) and the test counts become
// the markdown of the CI job summary and of the pull request comment. No file or network access here: the CI step reads
// the files and passes them in, so the function is unit-tested on its own (tests/coverage-markdown.test.ts).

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

/**
 * @param {{ total: Record<string, { pct: number }>, [file: string]: unknown }} summary  the json-summary file
 * @param {{ statements: number, branches: number, functions: number, lines: number }} thresholds  the floors
 * @param {{ passed: number, failed: number, skipped: number }} tests  the test counts of the run
 * @param {{ lowest?: number }} [options]  how many files to list, the least covered first (default 5)
 * @returns {string}
 */
export function coverageMarkdown(summary, thresholds, tests, options = {}) {
  const lowest = options.lowest ?? 5;
  const failedTests = tests.failed > 0;
  const lines = [COVERAGE_MARKER, "", `### ${failedTests ? "Tests failed" : "Tests passed"}`, ""];
  lines.push(`Passed ${tests.passed}, failed ${tests.failed}, skipped ${tests.skipped}.`, "");
  lines.push("| Metric | Coverage | Floor | Result |", "| --- | ---: | ---: | --- |");
  for (const [key, label] of METRICS) {
    const value = pct(summary.total?.[key]);
    const floor = thresholds[key];
    const ok = value !== null && value >= floor;
    lines.push(`| ${label} | ${value === null ? "n/a" : value.toFixed(2) + "%"} | ${floor}% | ${ok ? "ok" : "below floor"} |`);
  }
  const files = Object.entries(summary)
    .filter(([name]) => name !== "total")
    .map(([name, m]) => ({ name, lines: pct(m?.lines) }))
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
