import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { needsChangelog } from "../scripts/changelog-check.mjs";

// The pull request template and the Changelog check belong together: the template must not pass the check by itself.
const template = fs.readFileSync(path.resolve(import.meta.dirname, "../.github/pull_request_template.md"), "utf8");
const SRC = ["src/app/page.tsx"];

describe("the pull request template", () => {
  it("does not pass for a change under src/ when it is left unedited (LF or CRLF)", () => {
    expect(needsChangelog(SRC, template).ok).toBe(false);
    expect(needsChangelog(SRC, template.replace(/\n/g, "\r\n")).ok).toBe(false);
  });

  it("passes when the Changelog: line is filled in with a reason", () => {
    expect(template).toMatch(/^Changelog:$/m);
    expect(needsChangelog(SRC, template.replace(/^Changelog:$/m, "Changelog: none - refactor only")).ok).toBe(true);
  });

  it("keeps the sections of the pull requests of this repository", () => {
    for (const heading of [
      "## A változtatás típusa / Type of change",
      "## Rövid leírás / Summary",
      "## Kapcsolódó issue / Related issue",
      "## Ellenőrzőlista / Checklist",
    ]) {
      expect(template).toContain(heading);
    }
  });
});
