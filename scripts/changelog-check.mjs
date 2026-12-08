// The changelog rule of the pull request check (.github/workflows/changelog.yml).
//
// A pull request that changes a file under src/, drizzle/ or scripts/win/ must change CHANGELOG.md too, unless its text has
// a line that starts with `Changelog: none` and gives a reason on the same line. needsChangelog is a pure function (the
// tests pin it); the main part at the bottom only reads the changed file list from git and the pull request text from the
// environment. The text is never put into a shell command line: the workflow hands it over in PR_BODY.
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

// Path prefixes that carry product behavior or the Windows package. A path counts only when it STARTS with one of them
// (docs/src/x.md does not), so a documentation, test or tooling change needs no line.
export const GUARDED_PREFIXES = ["src/", "drizzle/", "scripts/win/"];

// The one file that satisfies the rule: the root CHANGELOG.md, spelled exactly (a docs/CHANGELOG.md or a changelog.md does not).
export const CHANGELOG_FILE = "CHANGELOG.md";

// The shortest reason that counts, in non-space characters: `Changelog: none - ok` is not a reason, `... - refactor` is.
export const MIN_REASON_CHARS = 3;

// `Changelog: none` at the start of a line, `none` ending there (not `nonexistent`), then the reason. One separator (`-` or
// `:`) between the words and the reason is allowed and does not count as part of the reason. Any other character after the
// words (a typographic dash, say) is simply the start of the reason.
const NONE_LINE = /^Changelog: none(?![A-Za-z0-9_])[ \t]*[-:]?[ \t]*(.*)$/;

// HTML comments are invisible in the rendered text and carry the instructions of the pull request template; a line inside
// one must never count, or the unedited template would pass the check. A comment that is opened and never closed runs to the
// end of the text (GitHub renders it that way), so everything after a stray `<!--` is invisible too and does not count.
const HTML_COMMENT = /<!--[\s\S]*?(?:-->|$)/g;

/** The reason of the first valid `Changelog: none` line of the text, or null when there is none. */
export function noneReason(prBody) {
  const text = String(prBody ?? "").replace(HTML_COMMENT, "");
  for (const line of text.split(/\r?\n/)) {
    const m = NONE_LINE.exec(line);
    if (m && m[1].replace(/\s/g, "").length >= MIN_REASON_CHARS) return m[1].trim();
  }
  return null;
}

/**
 * @param {string[]} changedFiles every path the pull request touches (git diff --name-only --no-renames: a rename shows
 *   its old and its new path, so a file moved into or out of src/ counts)
 * @param {string | undefined | null} prBody the pull request text
 * @returns {{ ok: boolean, guarded: string[], reason: string | null, message: string }}
 */
export function needsChangelog(changedFiles, prBody) {
  const files = changedFiles.filter((f) => f.length > 0);
  const guarded = files.filter((f) => GUARDED_PREFIXES.some((p) => f.startsWith(p)));
  if (guarded.length === 0) {
    return { ok: true, guarded, reason: null, message: "No file under src/, drizzle/ or scripts/win/ changed: no changelog line needed." };
  }
  if (files.includes(CHANGELOG_FILE)) {
    return { ok: true, guarded, reason: null, message: "CHANGELOG.md is part of this pull request." };
  }
  const reason = noneReason(prBody);
  if (reason !== null) {
    return { ok: true, guarded, reason, message: `No changelog line, by the author's decision: ${reason}` };
  }
  return {
    ok: false,
    guarded,
    reason: null,
    message:
      "This pull request changes " +
      guarded.length +
      " file(s) under src/, drizzle/ or scripts/win/ but not CHANGELOG.md. " +
      "Add a line under [Unreleased] in CHANGELOG.md, or write a line that starts with `Changelog: none` and gives the reason " +
      "(at least " +
      MIN_REASON_CHARS +
      " characters) in the pull request text.",
  };
}

/**
 * The command: the base and the head commit come in argv, the pull request text in env.PR_BODY, the changed files from
 * `listChangedFiles(base, head)` (git in the real run, a stub in a test). Returns the exit code: 0 passed, 1 failed the rule,
 * 2 wrong usage.
 */
export function main(argv, env, listChangedFiles, log) {
  const [base, head] = argv;
  if (!base || !head) {
    log.error("usage: node scripts/changelog-check.mjs <base sha> <head sha>   (the pull request text comes in PR_BODY)");
    return 2;
  }
  const verdict = needsChangelog(listChangedFiles(base, head), env.PR_BODY);
  log.log(verdict.message);
  if (verdict.guarded.length > 0) log.log("Guarded files: " + verdict.guarded.slice(0, 20).join(", "));
  return verdict.ok ? 0 : 1;
}

// Only when node runs this file, not when a test imports it. Three dots: what the head changed since it left the base (the
// merge base), so a base branch that moved on does not show up as changes of the pull request. --no-renames: a moved file
// shows its old and its new path.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const git = (base, head) =>
    execFileSync("git", ["diff", "--name-only", "--no-renames", `${base}...${head}`], { encoding: "utf8" }).split("\n");
  process.exit(main(process.argv.slice(2), process.env, git, console));
}
