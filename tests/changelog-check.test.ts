import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { CHANGELOG_FILE, GUARDED_PREFIXES, MIN_REASON_CHARS, main, needsChangelog, noneReason } from "../scripts/changelog-check.mjs";

// The rule of the Changelog check (scripts/changelog-check.mjs, run by .github/workflows/changelog.yml): a change under src/,
// drizzle/ or scripts/win/ needs CHANGELOG.md or a `Changelog: none` line with a reason in the pull request text.
const SRC = ["src/app/page.tsx"];
const ok = (files: string[], body?: string | null) => needsChangelog(files, body).ok;

describe("which paths need a changelog line", () => {
  it("lists the three guarded prefixes and nothing else", () => {
    expect(GUARDED_PREFIXES).toEqual(["src/", "drizzle/", "scripts/win/"]);
    expect(CHANGELOG_FILE).toBe("CHANGELOG.md");
  });

  it.each([
    ["src/app/page.tsx"],
    ["src/server/export/json-export.ts"],
    ["drizzle/0003_new.sql"],
    ["drizzle/meta/_journal.json"],
    ["scripts/win/start.bat"],
    ["scripts/win/launcher.cjs"],
  ])("fails for %s without a changelog line", (file) => {
    const v = needsChangelog([file], "");
    expect(v.ok).toBe(false);
    expect(v.guarded).toEqual([file]);
    expect(v.message).toContain("CHANGELOG.md");
  });

  it.each([
    ["README.md"],
    ["docs/hu/1-install.md"],
    ["tests/changelog-check.test.ts"],
    ["scripts/changelog-check.mjs"],
    [".github/workflows/changelog.yml"],
    ["package.json"],
    ["docs/src/x.md"], // the prefix counts at the START of the path only
    ["lib/drizzle/x.sql"],
    ["xsrc/a.ts"],
    ["src"], // a file called src is not the folder
    ["scripts/winx.txt"], // scripts/win/ is the folder, scripts/winx.txt is not in it
    ["scripts/win"],
  ])("passes for %s alone", (file) => {
    expect(needsChangelog([file], "").ok).toBe(true);
    expect(needsChangelog([file], "").guarded).toEqual([]);
  });

  it("passes for an empty list and for empty lines (the trailing newline of git)", () => {
    expect(ok([])).toBe(true);
    expect(ok(["", ""])).toBe(true);
  });

  it("looks at every path: one guarded file among many is enough", () => {
    expect(ok(["README.md", "docs/a.md", "src/b.ts", "tests/c.test.ts"])).toBe(false);
  });

  it("counts a rename into and out of src/ (git shows the old and the new path)", () => {
    expect(ok(["lib/old.ts", "src/new.ts"])).toBe(false);
    expect(ok(["src/old.ts", "lib/new.ts"])).toBe(false);
  });
});

describe("the CHANGELOG.md file", () => {
  it("satisfies the rule only as the exact root file", () => {
    expect(needsChangelog([...SRC, "CHANGELOG.md"], "").ok).toBe(true);
    expect(needsChangelog([...SRC, "CHANGELOG.md"], "").message).toContain("part of this pull request");
    expect(ok([...SRC, "docs/CHANGELOG.md"])).toBe(false);
    expect(ok([...SRC, "changelog.md"])).toBe(false);
    expect(ok([...SRC, "CHANGELOG.MD"])).toBe(false);
    expect(ok([...SRC, "CHANGELOG.md.bak"])).toBe(false);
  });
});

describe("the Changelog: none line", () => {
  it.each([
    ["Changelog: none - refactor only", "refactor only"],
    ["Changelog: none: tests only", "tests only"],
    ["Changelog: none no behavior change", "no behavior change"],
    ["Changelog: none   -   spaced out", "spaced out"],
    ["Changelog: none - abc", "abc"], // exactly the minimum
    ["Summary\r\n\r\nChangelog: none - moved the form helpers\r\n\r\n## Checklist", "moved the form helpers"], // CRLF, GitHub style
    ["first\nChangelog: none - second line wins nothing\nlast", "second line wins nothing"],
  ])("accepts %j", (body, reason) => {
    const v = needsChangelog(SRC, body);
    expect(v.ok).toBe(true);
    expect(v.reason).toBe(reason);
    expect(v.message).toContain(reason);
  });

  it.each([
    ["Changelog: none"], // no reason at all
    ["Changelog: none "],
    ["Changelog: none -"], // a separator is not a reason
    ["Changelog: none - x"], // shorter than the minimum
    ["Changelog: none - ab"],
    ["Changelog: none -\nrefactor only"], // the reason is on the NEXT line
    ["see Changelog: none - refactor only"], // mid-line
    ["- Changelog: none - refactor only"], // a list item is mid-line too
    ["  Changelog: none - refactor only"], // indented
    ["> Changelog: none - refactor only"], // quoted
    ["changelog: none - refactor only"], // spelled differently
    ["Changelog:none - refactor only"],
    ["Changelog: None - refactor only"],
    ["Changelog: nonexistent change here"], // `none` must end the word
    ["Changelog: none1 reason"],
    ["Changelog: updated"],
    ["Changelog:"],
    ["<!-- Changelog: none - refactor only -->"], // inside an HTML comment
    ["<!--\nChangelog: none - refactor only\n-->"], // inside a multi-line comment
    ["<!-- Changelog: none - refactor only"], // a comment opened and never closed runs to the end
    ["intro\n<!--\nChangelog: none - refactor only\nmore text"],
    ["<!-- one -->\n<!-- two\nChangelog: none - refactor only"], // the first comment closes, the second does not
    [""],
  ])("rejects %j for a change under src/", (body) => {
    expect(needsChangelog(SRC, body).ok).toBe(false);
  });

  it.each([
    ["Changelog: none - refactor only\n<!-- a stray opening"], // the line before an unclosed comment counts
    ["<!-- note -->\nChangelog: none - refactor only"], // after a closed comment too
    ["<!-- a --> text <!-- b -->\nChangelog: none - refactor only"],
  ])("still reads the visible lines around comments: %j", (body) => {
    expect(needsChangelog(SRC, body).ok).toBe(true);
  });

  it("takes the first valid line when an invalid one comes before it", () => {
    expect(noneReason("Changelog: none\nChangelog: none - a real reason")).toBe("a real reason");
  });

  it("counts the reason in non-space characters, not in bytes", () => {
    expect(MIN_REASON_CHARS).toBe(3);
    expect(noneReason("Changelog: none - a b")).toBeNull(); // two non-space characters
    expect(noneReason("Changelog: none - a b c")).toBe("a b c");
    expect(noneReason("Changelog: none - ééé")).toBe("ééé");
  });

  it("treats a missing text like an empty one", () => {
    expect(needsChangelog(SRC, undefined).ok).toBe(false);
    expect(needsChangelog(SRC, null).ok).toBe(false);
    expect(noneReason(undefined)).toBeNull();
  });

  it("is not needed for a change outside the guarded paths, with or without the line", () => {
    expect(needsChangelog(["README.md"], "").ok).toBe(true);
    expect(needsChangelog(["README.md"], "Changelog: none - docs").ok).toBe(true);
    expect(needsChangelog(["README.md"], "").message).toContain("no changelog line needed");
  });
});

describe("main (the command, with the git call replaced by a stub)", () => {
  function call(argv: string[], env: { PR_BODY?: string }, files: string[]) {
    const lines: string[] = [];
    const errors: string[] = [];
    const calls: string[][] = [];
    const code = main(
      argv,
      env,
      (base, head) => {
        calls.push([base, head]);
        return files;
      },
      { log: (l) => lines.push(l), error: (l) => errors.push(l) },
    );
    return { code, lines, errors, calls };
  }

  it("fails with exit 1, prints the verdict and the guarded files, and diffs the base it was given against the head it was given", () => {
    const r = call(["abc123", "def456"], { PR_BODY: "" }, ["src/a.ts", "README.md"]);
    expect(r.code).toBe(1);
    expect(r.calls).toEqual([["abc123", "def456"]]);
    expect(r.lines[0]).toContain("CHANGELOG.md");
    expect(r.lines[1]).toBe("Guarded files: src/a.ts");
  });

  it("passes with exit 0 for the CHANGELOG.md, for a reason in PR_BODY, and for a docs-only change", () => {
    expect(call(["b", "h"], { PR_BODY: "" }, ["src/a.ts", "CHANGELOG.md"]).code).toBe(0);
    expect(call(["b", "h"], { PR_BODY: "Changelog: none - refactor only" }, ["src/a.ts"]).code).toBe(0);
    const docs = call(["b", "h"], {}, ["README.md"]);
    expect(docs.code).toBe(0);
    expect(docs.lines).toHaveLength(1); // no "Guarded files" line when nothing is guarded
  });

  it("lists at most 20 guarded files", () => {
    const many = Array.from({ length: 30 }, (_, i) => `src/f${i}.ts`);
    const r = call(["b", "h"], {}, many);
    expect(r.lines[1].split(", ")).toHaveLength(20);
  });

  it.each([[[]], [["b"]], [["", "h"]], [["b", ""]]])("exits 2 with a usage line and does not call git for the arguments %j", (argv) => {
    const r = call(argv, {}, ["src/a.ts"]);
    expect(r.code).toBe(2);
    expect(r.errors[0]).toContain("usage");
    expect(r.errors[0]).toContain("<head sha>");
    expect(r.calls).toEqual([]);
  });
});

describe("the command line", () => {
  const SCRIPT = path.resolve(import.meta.dirname, "../scripts/changelog-check.mjs");
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });

  // A throwaway repository with a base commit; `change` writes files for the second commit.
  function repo(change: Record<string, string | null>): { dir: string; base: string; head: string } {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "changelog-check-")));
    dirs.push(dir);
    const git = (...args: string[]) =>
      execFileSync("git", ["-c", "user.name=agent-a", "-c", "user.email=agent-a@example.invalid", ...args], { cwd: dir, encoding: "utf8" });
    git("init", "-q");
    fs.mkdirSync(path.join(dir, "src"));
    fs.writeFileSync(path.join(dir, "src/old.ts"), "export const a = 1;\n");
    fs.writeFileSync(path.join(dir, "README.md"), "x\n");
    git("add", "-A");
    git("commit", "-q", "-m", "base");
    const base = git("rev-parse", "HEAD").trim();
    for (const [file, text] of Object.entries(change)) {
      if (text === null) {
        fs.rmSync(path.join(dir, file)); // a delete: with the new file elsewhere, git shows a rename-like pair
        continue;
      }
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), text);
    }
    git("add", "-A");
    git("commit", "-q", "--allow-empty", "-m", "change");
    return { dir, base, head: git("rev-parse", "HEAD").trim() };
  }

  function run(dir: string, args: string[], body?: string) {
    const env: NodeJS.ProcessEnv = { ...process.env };
    delete env.PR_BODY;
    if (body !== undefined) env.PR_BODY = body;
    const r = spawnSync("node", [SCRIPT, ...args], { cwd: dir, env, encoding: "utf8" });
    return { code: r.status, out: r.stdout, err: r.stderr };
  }

  it("exits 1 and names the guarded files when src/ changed without a line", () => {
    const { dir, base, head } = repo({ "src/new.ts": "export const b = 2;\n" });
    const r = run(dir, [base, head], "");
    expect(r.code).toBe(1);
    expect(r.out).toContain("CHANGELOG.md");
    expect(r.out).toContain("src/new.ts");
  });

  it("exits 0 with the CHANGELOG.md in the same change", () => {
    const { dir, base, head } = repo({ "src/new.ts": "export const b = 2;\n", "CHANGELOG.md": "# Changelog\n" });
    expect(run(dir, [base, head], "").code).toBe(0);
  });

  it("exits 0 with a Changelog: none line with a reason in PR_BODY, exits 1 without the reason", () => {
    const { dir, base, head } = repo({ "src/new.ts": "export const b = 2;\n" });
    expect(run(dir, [base, head], "Changelog: none - refactor only").code).toBe(0);
    expect(run(dir, [base, head], "Changelog: none").code).toBe(1);
  });

  it("treats an unset PR_BODY like an empty text", () => {
    const { dir, base, head } = repo({ "src/new.ts": "export const b = 2;\n" });
    expect(run(dir, [base, head]).code).toBe(1);
  });

  it("exits 0 for a documentation-only change", () => {
    const { dir, base, head } = repo({ "README.md": "changed\n" });
    expect(run(dir, [base, head], "").code).toBe(0);
  });

  it("sees a file moved out of src/ and one moved into it (a rename is not folded into its new path only)", () => {
    const out = repo({ "src/old.ts": null, "lib/new.ts": "export const a = 1;\n" });
    expect(run(out.dir, [out.base, out.head], "").code).toBe(1);
    const into = repo({ "src/x.ts": "export const c = 3;\n", "README.md": null });
    expect(run(into.dir, [into.base, into.head], "").code).toBe(1);
  });

  it("is not fooled by a shell command in the text: it is read from the environment only", () => {
    const { dir, base, head } = repo({ "src/new.ts": "export const b = 2;\n" });
    const r = run(dir, [base, head], "Changelog: none - $(touch injected) `touch injected`");
    expect(r.code).toBe(0);
    expect(fs.existsSync(path.join(dir, "injected"))).toBe(false);
  });

  it("exits 2 with a usage line when the base or the head commit is missing", () => {
    const { dir, base } = repo({});
    for (const args of [[], [base]]) {
      const r = run(dir, args, "");
      expect(r.code).toBe(2);
      expect(r.err).toContain("usage");
    }
  });

  it("diffs from the merge base: what the base branch changed after the pull request forked is not the pull request's", () => {
    const { dir, base, head } = repo({ "README.md": "pull request text change\n" });
    const git = (...args: string[]) =>
      execFileSync("git", ["-c", "user.name=agent-a", "-c", "user.email=agent-a@example.invalid", ...args], { cwd: dir, encoding: "utf8" });
    git("checkout", "-q", "-b", "moved-on", base);
    fs.writeFileSync(path.join(dir, "src/old.ts"), "export const a = 2;\n");
    git("commit", "-q", "-am", "the base branch changes src");
    const moved = git("rev-parse", "HEAD").trim();
    expect(run(dir, [moved, head], "").code).toBe(0); // only README.md is the pull request's own change
    const two = git("diff", "--name-only", moved, head).split("\n");
    expect(two).toContain("src/old.ts"); // the two-dot form would have blamed the pull request for it
  });
});
