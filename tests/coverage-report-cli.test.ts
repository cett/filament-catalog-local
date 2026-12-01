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

function run(cwd: string, checks?: string): string {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.CHECKS_RESULT;
  if (checks !== undefined) env.CHECKS_RESULT = checks;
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
});

// The workflow itself cannot be run here; what it must say can be read: the comment job has to run after a RED checks job, or the
// pull request keeps the comment (the green numbers) of an earlier run on a red head.
describe(".github/workflows/ci.yml: the comment job after a failed checks job", () => {
  const yml = fs.readFileSync(path.resolve(import.meta.dirname, "../.github/workflows/ci.yml"), "utf8");
  const report = yml.slice(yml.indexOf("\n  report:"));

  it("the report job runs with always(), and still only for a pull request of this repository", () => {
    expect(report).toMatch(
      /^ {4}if: always\(\) && github\.event_name == 'pull_request' && github\.event\.pull_request\.head\.repo\.full_name == github\.repository$/m,
    );
  });

  it("a missing coverage artifact does not fail the job, and both steps get the result of the checks job", () => {
    expect(report).toMatch(/uses: actions\/download-artifact@v4\n {8}continue-on-error: true/);
    expect(report).toContain("CHECKS_RESULT: ${{ needs.checks.result }}");
    expect(yml.slice(0, yml.indexOf("\n  report:"))).toContain("CHECKS_RESULT: ${{ job.status }}");
  });

  it("the comment lookup reads the whole list: sed -n 1p, not head, so a closed pipe cannot end the step with exit 141", () => {
    expect(report).toContain("| sed -n 1p)");
    expect(report).not.toMatch(/\|\s*head\b(?!.*#)/m);
  });
});
