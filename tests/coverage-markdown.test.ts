import { describe, expect, it } from "vitest";
import {
  COVERAGE_MARKER,
  E2E_RESULT_FILE,
  coverageMarkdown,
  e2eMarkdown,
  repoRelative,
  reportMarkdown,
  unavailableMarkdown,
} from "../scripts/coverage-markdown.mjs";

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

describe("e2eMarkdown: the end-to-end part, apart from the coverage", () => {
  // the shape of the json reporter of Playwright: files are the top suites, describe blocks nest, a failed spec has ok: false
  const stats = (o: Record<string, number>) => ({
    startTime: "2026-01-01T00:00:00.000Z",
    duration: 12345,
    expected: 0,
    skipped: 0,
    unexpected: 0,
    flaky: 0,
    ...o,
  });
  const green = { stats: stats({ expected: 33 }), suites: [] };
  const red = {
    stats: stats({ expected: 30, unexpected: 2, skipped: 1 }),
    suites: [
      {
        title: "02-flow.spec.ts",
        specs: [{ title: "top level spec", ok: false }],
        suites: [
          {
            title: "group a",
            specs: [
              { title: "ok one", ok: true },
              { title: "broken one", ok: false },
            ],
            suites: [],
          },
        ],
      },
    ],
  };
  const gone = (path: string) => {
    throw Object.assign(new Error(`no such file ${path}`), { code: "ENOENT" });
  };
  const only = (raw: unknown) => (path: string) => (path === E2E_RESULT_FILE ? raw : gone(path));

  it("a green run: the counts and the duration, no failure list", () => {
    const md = e2eMarkdown(only(green), "success");
    expect(md).toContain("### End-to-end tests passed");
    expect(md).toContain("Passed 33, failed 0, flaky 0, skipped 0 in 12.3 s.");
    expect(md).not.toContain("Failed:");
  });

  it("a red run: the title says failed and every failed spec is listed with its file and group, a passed one is not", () => {
    const md = e2eMarkdown(only(red), "failure");
    expect(md).toContain("### End-to-end tests failed");
    expect(md).toContain("Passed 30, failed 2, flaky 0, skipped 1");
    expect(md).toContain("- 02-flow.spec.ts > top level spec");
    expect(md).toContain("- 02-flow.spec.ts > group a > broken one");
    expect(md).not.toContain("ok one");
  });

  it("a run that passed only on a retry is named as such, not as a clean pass", () => {
    const md = e2eMarkdown(only({ stats: stats({ expected: 10, flaky: 1 }), suites: [] }), "success");
    expect(md).toContain("### End-to-end tests passed, with flaky ones");
    expect(md).toContain("flaky 1");
  });

  it("no result file and no end-to-end job known: nothing is added, and it is no error", () => {
    expect(e2eMarkdown(gone, undefined)).toBe("");
    expect(e2eMarkdown(gone, "")).toBe("");
  });

  it("no result file although the job ran: the section says so with the job result, so a red job is not silent", () => {
    const md = e2eMarkdown(gone, "failure");
    expect(md).toContain("### End-to-end tests: no result");
    expect(md).toContain("job result: failure");
    expect(md).toContain("ENOENT");
  });

  it("a file without test counts is reported as unreadable, never thrown and never read as a pass", () => {
    for (const raw of [{}, { stats: {} }, { stats: { expected: "33" } }, null]) {
      const md = e2eMarkdown(only(raw), "success");
      expect(md).toContain("### End-to-end tests: result unreadable");
      expect(md).not.toContain("passed");
    }
  });
});

describe("reportMarkdown with an end-to-end result: the coverage part stays what it was", () => {
  const files: Record<string, unknown> = {
    "coverage/tests.json": { numPassedTests: 7, numFailedTests: 0 },
    "coverage/coverage-summary.json": summary,
    "coverage-thresholds.json": floors,
    [E2E_RESULT_FILE]: { stats: { startTime: "x", duration: 1000, expected: 3, unexpected: 1, flaky: 0, skipped: 0 }, suites: [] },
  };
  const read = (present: string[]) => (path: string) => {
    if (!present.includes(path)) throw Object.assign(new Error(`no such file ${path}`), { code: "ENOENT" });
    return files[path];
  };
  const COVERAGE = ["coverage/tests.json", "coverage/coverage-summary.json", "coverage-thresholds.json"];

  it("a failed end-to-end run does not change the coverage title, the numbers or the marker", () => {
    const withE2e = reportMarkdown(read([...COVERAGE, E2E_RESULT_FILE]), { checks: "success", e2e: "failure" });
    const without = reportMarkdown(read(COVERAGE), { checks: "success" });
    expect(withE2e.startsWith(without)).toBe(true); // the coverage part is byte for byte the same, the end-to-end part follows
    expect(withE2e.startsWith(COVERAGE_MARKER)).toBe(true);
    expect(withE2e).toContain("### Tests passed");
    expect(withE2e).toContain("### End-to-end tests failed");
  });

  it("a missing end-to-end file is no error in the coverage report: the report is the coverage report", () => {
    const md = reportMarkdown(read(COVERAGE), { checks: "success" });
    expect(md).toContain("### Tests passed");
    expect(md).not.toContain("End-to-end");
  });

  it("the end-to-end part is there when the coverage is unavailable, and the marker stays first", () => {
    const md = reportMarkdown(read([E2E_RESULT_FILE]), { checks: "failure", e2e: "failure" });
    expect(md.startsWith(COVERAGE_MARKER)).toBe(true);
    expect(md).toContain("### Checks failed, no coverage");
    expect(md).toContain("### End-to-end tests failed");
  });
});
