import { describe, expect, it } from "vitest";
import { COVERAGE_MARKER, coverageMarkdown, repoRelative, reportMarkdown, unavailableMarkdown } from "../scripts/coverage-markdown.mjs";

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

describe("repoRelative: the file names of the table are relative to the repository", () => {
  const root = "/home/runner/work/app/app";

  it("cuts the root off an absolute runner path, and leaves a path outside the root and a relative one as they are", () => {
    expect(repoRelative(`${root}/src/server/uploads.ts`, root)).toBe("src/server/uploads.ts");
    expect(repoRelative("/elsewhere/src/a.ts", root)).toBe("/elsewhere/src/a.ts");
    expect(repoRelative("src/a.ts", root)).toBe("src/a.ts");
    expect(repoRelative(`${root}/src/a.ts`)).toBe(`${root}/src/a.ts`);
  });

  it("does not cut a sibling directory that only starts with the same characters", () => {
    expect(repoRelative(`${root}-other/src/a.ts`, root)).toBe(`${root}-other/src/a.ts`);
  });

  it("takes a root with a trailing slash and backslash separators", () => {
    expect(repoRelative(`${root}/src/a.ts`, `${root}/`)).toBe("src/a.ts");
    expect(repoRelative("C:\\work\\app\\src\\a.ts", "C:\\work\\app")).toBe("src/a.ts");
  });

  it("is what the table prints: no runner path is left in the comment", () => {
    const abs = { total: summary.total, [`${root}/src/a.ts`]: { lines: { pct: 40 } } };
    const md = coverageMarkdown(abs, floors, { passed: 1, failed: 0, skipped: 0 }, { root });
    expect(md).toContain("| src/a.ts | 40.00% |");
    expect(md).not.toContain("/home/runner");
  });
});

describe("a failed run: the comment says so and carries no coverage of another commit", () => {
  const tests = { numPassedTests: 7, numFailedTests: 2, numPendingTests: 1, numTodoTests: 1 };
  const files: Record<string, unknown> = {
    "coverage/tests.json": tests,
    "coverage/coverage-summary.json": summary,
    "coverage-thresholds.json": floors,
  };
  const reader = (present: string[]) => (path: string) => {
    if (!present.includes(path)) throw Object.assign(new Error(`no such file ${path}`), { code: "ENOENT" });
    return files[path];
  };
  const ALL = Object.keys(files);

  it("a checks job that succeeded (or no result given) is the normal report, with no checks-failure line", () => {
    const md = reportMarkdown(reader(ALL), { checks: "success" });
    expect(md).toContain("### Tests failed"); // the two failed tests of the fixture
    expect(md).not.toContain("did not succeed");
    expect(reportMarkdown(reader(ALL))).not.toContain("did not succeed"); // no result given: nothing is claimed
  });

  it("a failed checks job with the files present says so next to the numbers of this run", () => {
    const green: Record<string, unknown> = { ...files, "coverage/tests.json": { numPassedTests: 5, numFailedTests: 0 } };
    const md = reportMarkdown((p: string) => green[p] ?? reader(ALL)(p), { checks: "failure" });
    expect(md).toContain("### Checks failed");
    expect(md).toContain("The checks did not succeed (result: failure).");
    expect(md).toContain("| Statements | 80.50% |");
  });

  it("no coverage file at all (checks failed before the tests, the artifact is missing): the marker is there and the old comment is replaced", () => {
    const md = reportMarkdown(reader([]), { checks: "failure" });
    expect(md.startsWith(COVERAGE_MARKER)).toBe(true); // the marker is how the comment step finds the comment to replace
    expect(md).toContain("### Checks failed, no coverage");
    expect(md).toContain("result: failure");
    expect(md).toContain("no longer applies");
    expect(md).toContain("ENOENT");
    expect(md).not.toMatch(/\d+\.\d\d%/); // no coverage number
  });

  it("the tests are known, the coverage is not (a red test run writes no coverage): the counts stay, no coverage number", () => {
    const md = reportMarkdown(reader(["coverage/tests.json"]), { checks: "failure" });
    expect(md.startsWith(COVERAGE_MARKER)).toBe(true);
    expect(md).toContain("Passed 7, failed 2, skipped 2.");
    expect(md).toContain("### Checks failed, no coverage");
    expect(md).not.toMatch(/\d+\.\d\d%/);
  });

  it("a file that is not JSON is reported with its message, never thrown, and the marker is kept", () => {
    const read = (p: string) => {
      if (p === "coverage/tests.json") return tests;
      throw new SyntaxError("Unexpected token } in JSON");
    };
    const md = reportMarkdown(read, { checks: "success" });
    expect(md.startsWith(COVERAGE_MARKER)).toBe(true);
    expect(md).toContain("### Coverage report unavailable");
    expect(md).toContain("Unexpected token } in JSON");
    expect(md).not.toContain("did not succeed");
  });

  it("an unavailable report of a run that is not known to have failed does not claim a failure", () => {
    expect(unavailableMarkdown("ENOENT", undefined)).toContain("### Coverage report unavailable");
    expect(unavailableMarkdown("ENOENT", "success")).not.toContain("did not succeed");
    for (const r of ["failure", "cancelled", "skipped"]) expect(unavailableMarkdown("ENOENT", r)).toContain(`result: ${r}`);
  });
});
