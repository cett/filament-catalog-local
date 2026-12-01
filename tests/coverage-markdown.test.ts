import { describe, expect, it } from "vitest";
import { COVERAGE_MARKER, coverageMarkdown } from "../scripts/coverage-markdown.mjs";

const summary = {
  total: { statements: { pct: 80.5 }, branches: { pct: 60 }, functions: { pct: 70 }, lines: { pct: 79.9 } },
  "src/a.ts": { lines: { pct: 40 } },
  "src/b.ts": { lines: { pct: 95 } },
  "src/c.ts": { lines: { pct: 10 } },
};
const floors = { statements: 80, branches: 50, functions: 70, lines: 80 };

describe("coverageMarkdown: the CI summary and the pull request comment", () => {
  it("starts with the marker the comment is found by, and names the tests as passed when none failed", () => {
    const md = coverageMarkdown(summary, floors, { passed: 10, failed: 0, skipped: 1 });
    expect(md.startsWith(COVERAGE_MARKER)).toBe(true);
    expect(md).toContain("### Tests passed");
    expect(md).toContain("Passed 10, failed 0, skipped 1.");
  });

  it("names the tests as failed when any failed", () => {
    expect(coverageMarkdown(summary, floors, { passed: 9, failed: 1, skipped: 0 })).toContain("### Tests failed");
  });

  it("marks a metric below its floor, and a metric at its floor as ok", () => {
    const md = coverageMarkdown(summary, floors, { passed: 1, failed: 0, skipped: 0 });
    expect(md).toContain("| Statements | 80.50% | 80% | ok |");
    expect(md).toContain("| Lines | 79.90% | 80% | below floor |");
  });

  it("lists the least covered files first, and a missing total shows n/a", () => {
    const md = coverageMarkdown(
      { "src/x.ts": { lines: { pct: 50 } }, ...summary },
      floors,
      { passed: 1, failed: 0, skipped: 0 },
      { lowest: 2 },
    );
    const listed = md.split("\n").filter((l) => /^\| src\//.test(l));
    expect(listed).toEqual(["| src/c.ts | 10.00% |", "| src/a.ts | 40.00% |"]);
    expect(coverageMarkdown({}, floors, { passed: 0, failed: 0, skipped: 0 })).toContain("| Statements | n/a | 80% | below floor |");
  });
});
