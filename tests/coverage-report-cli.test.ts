import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

// The CLI the CI steps run (scripts/coverage-report.mjs): its stdout is the job summary and the pull request comment. It is run
// as a process here, in a directory of its own, the way the workflow runs it, with the result of the checks job in CHECKS_RESULT.
const SCRIPT = path.resolve(import.meta.dirname, "../scripts/coverage-report.mjs");
const dirs: string[] = [];

function workdir(): string {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "coverage-report-cli-")));
  dirs.push(dir);
  return dir;
}

function run(cwd: string, checks?: string, e2e?: string): string {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.CHECKS_RESULT;
  delete env.E2E_RESULT;
  if (checks !== undefined) env.CHECKS_RESULT = checks;
  if (e2e !== undefined) env.E2E_RESULT = e2e;
  return execFileSync(process.execPath, [SCRIPT], { cwd, env, encoding: "utf8" });
}

afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

describe("scripts/coverage-report.mjs as the workflow runs it", () => {
  it("an empty working directory (no artifact downloaded): exit 0, the marker, the failed checks and no coverage number", () => {
    const out = run(workdir(), "failure");
    expect(out.startsWith("<!-- ci-coverage-report -->")).toBe(true);
    expect(out).toContain("### Checks failed, no coverage");
    expect(out).toContain("result: failure");
    expect(out).toContain("ENOENT");
    expect(out).not.toMatch(/\d+\.\d\d%/);
  });

  it("without CHECKS_RESULT a missing file is only unavailable, no failure is claimed", () => {
    const out = run(workdir());
    expect(out).toContain("### Coverage report unavailable");
    expect(out).not.toContain("did not succeed");
  });

  it("the files of a run give the report, the file names relative to the working directory, and the result of the checks", () => {
    const dir = workdir();
    fs.mkdirSync(path.join(dir, "coverage"));
    fs.writeFileSync(
      path.join(dir, "coverage-thresholds.json"),
      JSON.stringify({ statements: 50, branches: 50, functions: 50, lines: 50 }),
    );
    fs.writeFileSync(path.join(dir, "coverage/tests.json"), JSON.stringify({ numPassedTests: 3, numFailedTests: 0, numPendingTests: 0 }));
    fs.writeFileSync(
      path.join(dir, "coverage/coverage-summary.json"),
      JSON.stringify({
        total: { statements: { pct: 60 }, branches: { pct: 60 }, functions: { pct: 60 }, lines: { pct: 60 } },
        [path.join(dir, "src/a.ts")]: { lines: { pct: 12.5 } },
      }),
    );
    const out = run(dir, "success");
    expect(out).toContain("### Tests passed");
    expect(out).toContain("| Statements | 60.00% | 50% | ok |");
    expect(out).toContain("| src/a.ts | 12.50% |");
    expect(out).not.toContain(dir);
    expect(run(dir, "failure")).toContain("### Checks failed");
  });

  it("the end-to-end result is read from the folder the artifact is downloaded to, and a missing one is no error", () => {
    const dir = workdir();
    // no E2E_RESULT and no file: the report is the coverage report, as it was before the end-to-end job existed
    expect(run(dir, "success")).not.toContain("End-to-end");
    // the job ran but left no file: the report says so
    expect(run(dir, "success", "failure")).toContain("### End-to-end tests: no result");
    // the file where the workflow downloads it
    fs.mkdirSync(path.join(dir, "e2e-result"));
    fs.writeFileSync(
      path.join(dir, "e2e-result/e2e-results.json"),
      JSON.stringify({ stats: { expected: 4, unexpected: 0, flaky: 0, skipped: 0, duration: 2000 }, suites: [] }),
    );
    const out = run(dir, "success", "success");
    expect(out).toContain("### End-to-end tests passed");
    expect(out).toContain("Passed 4, failed 0, flaky 0, skipped 0 in 2.0 s.");
  });
});

// The end-to-end job summary (scripts/e2e-report.mjs): the file is where the reporter of Playwright wrote it, in the working directory.
describe("scripts/e2e-report.mjs as the end-to-end job runs it", () => {
  const E2E_SCRIPT = path.resolve(import.meta.dirname, "../scripts/e2e-report.mjs");
  const runE2e = (cwd: string, result?: string) => {
    const env: NodeJS.ProcessEnv = { ...process.env };
    delete env.E2E_RESULT;
    if (result !== undefined) env.E2E_RESULT = result;
    return execFileSync(process.execPath, [E2E_SCRIPT], { cwd, env, encoding: "utf8" });
  };

  it("prints the counts and the failed specs from e2e-results.json, with no coverage part and no marker", () => {
    const dir = workdir();
    fs.writeFileSync(
      path.join(dir, "e2e-results.json"),
      JSON.stringify({
        stats: { expected: 5, unexpected: 1, flaky: 0, skipped: 0, duration: 1500 },
        suites: [{ title: "a.spec.ts", specs: [{ title: "broken", ok: false }] }],
      }),
    );
    const out = runE2e(dir, "failure");
    expect(out).toContain("### End-to-end tests failed");
    expect(out).toContain("- a.spec.ts > broken");
    expect(out).not.toContain("ci-coverage-report");
    expect(out).not.toContain("Coverage");
  });

  it("no file: exit 0 and a line that says there is no result, never a pass", () => {
    const out = runE2e(workdir(), "failure");
    expect(out).toContain("### End-to-end tests: no result");
    expect(out).not.toContain("passed");
  });
});

// The workflow itself cannot be run here; what it must say can be read: the comment job has to run after a RED checks job, or the
// pull request keeps the comment (the green numbers) of an earlier run on a red head.
describe(".github/workflows/ci.yml: the comment job after a failed checks job", () => {
  const yml = fs.readFileSync(path.resolve(import.meta.dirname, "../.github/workflows/ci.yml"), "utf8");
  const report = yml.slice(yml.indexOf("\n  report:"));

  it("the report job runs with always(), and still only for a pull request of this repository", () => {
    expect(report).toMatch(
      /^ {4}if: always\(\) && github\.event_name == 'pull_request' && github\.event\.pull_request\.head\.repo\.full_name == github\.repository(?: && .+)?$/m,
    );
  });

  // A Dependabot branch is in this repository, but its run gets a read-only token: the comment step would fail and put a red cross
  // on a pull request whose checks are green. The clause is the last term of the condition, with the actor compared by !=.
  it("the report job does not run for Dependabot", () => {
    expect(report).toMatch(/^ {4}if: always\(\) && .+ && github\.actor != 'dependabot\[bot\]'$/m);
  });

  it("a missing coverage artifact does not fail the job, and both steps get the result of the checks job", () => {
    expect(report).toMatch(/uses: actions\/download-artifact@v4\n {8}continue-on-error: true/);
    expect(report).toContain("CHECKS_RESULT: ${{ needs.checks.result }}");
    expect(yml.slice(0, yml.indexOf("\n  report:"))).toContain("CHECKS_RESULT: ${{ job.status }}");
  });

  // The end-to-end job: a job of its own (a flaky browser must not hide the unit-test result), with the browser cached under the
  // version of Playwright, the report and traces kept on a failure, and its result handed to the comment job.
  const e2e = yml.slice(yml.indexOf("\n  e2e:"), yml.indexOf("\n  report:"));

  it("the end-to-end tests are a job of their own: not a step of the checks job, and the checks job does not need them", () => {
    expect(yml.indexOf("\n  e2e:")).toBeGreaterThan(0);
    // the comment that introduces the e2e job sits just above it, so comments are left out of what is looked at
    const checks = yml
      .slice(yml.indexOf("\n  checks:"), yml.indexOf("\n  e2e:"))
      .split("\n")
      .filter((l) => !l.trim().startsWith("#"))
      .join("\n");
    expect(checks).not.toMatch(/playwright|npm run e2e/i);
    expect(e2e).toContain("run: npm run e2e");
    expect(e2e).not.toMatch(/^ {4}needs:/m);
  });

  it("the browser cache is keyed by the Playwright version, and the install runs on a miss while the libraries run on a hit", () => {
    expect(e2e).toContain("path: ~/.cache/ms-playwright");
    expect(e2e).toContain("key: playwright-${{ runner.os }}-${{ steps.playwright.outputs.version }}");
    expect(e2e).toMatch(/if: steps\.browsers\.outputs\.cache-hit != 'true'\n {8}run: npx playwright install --with-deps chromium/);
    expect(e2e).toMatch(/if: steps\.browsers\.outputs\.cache-hit == 'true'\n {8}run: npx playwright install-deps chromium/);
  });

  it("the result is kept always and the report with the traces on a failure, and the job summary gets the end-to-end part", () => {
    expect(e2e).toMatch(
      /if: always\(\)\n {8}uses: actions\/upload-artifact@v4\n {8}with:\n {10}name: e2e-result\n {10}path: e2e-results\.json/,
    );
    expect(e2e).toMatch(/if: failure\(\)\n {8}uses: actions\/upload-artifact@v4\n {8}with:\n {10}name: e2e-report/);
    expect(e2e).toContain("playwright-report/");
    expect(e2e).toContain("test-results/");
    expect(e2e).toContain("E2E_RESULT: ${{ job.status }}");
    expect(e2e).toContain('run: node scripts/e2e-report.mjs >> "$GITHUB_STEP_SUMMARY"');
  });

  it("the comment job waits for the end-to-end job, takes its result artifact into a folder of its own and passes its result on", () => {
    expect(report).toMatch(/^ {4}needs: \[checks, e2e\]$/m);
    expect(report).toMatch(/continue-on-error: true\n {8}with:\n {10}name: e2e-result\n {10}path: e2e-result\n/);
    expect(report).toContain("E2E_RESULT: ${{ needs.e2e.result }}");
  });

  it("the comment lookup reads the whole list: sed -n 1p, not head, so a closed pipe cannot end the step with exit 141", () => {
    expect(report).toContain("| sed -n 1p)");
    expect(report).not.toMatch(/\|\s*head\b(?!.*#)/m);
  });
});
