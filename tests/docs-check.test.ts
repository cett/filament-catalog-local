import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ENV_VARS } from "@/config/env";
import {
  CHAPTERS,
  PENDING_D3,
  README_MAX_LINES,
  checkDocs,
  extractEnvNames,
  fsRepo,
  headings,
  lineCount,
  main,
  namesScript,
  slugs,
  type DocsRepo,
  type PendingScript,
} from "../scripts/docs-check.mjs";

// The documentation check (scripts/docs-check.mjs, `npm run docs:check`, a step of the checks job of the CI): the chapter files and
// their heading structure (C1), the environment table (C2), the npm scripts in the development chapter (C3, C4), the relative links
// and anchors (C5) and the length of the README (C6). The cells run on an in-memory repository; one cell runs on the real one.
const ROOT = path.resolve(import.meta.dirname, "..");

type Files = Record<string, string>;

function repoOf(files: Files, extra: Partial<DocsRepo> = {}): DocsRepo {
  const keys = Object.keys(files);
  return {
    read: (f) => (Object.hasOwn(files, f) ? files[f] : null),
    readdir: (d) => {
      const names = new Set(keys.filter((k) => k.startsWith(d + "/")).map((k) => k.slice(d.length + 1).split("/")[0]));
      return names.size > 0 ? [...names] : null;
    },
    exists: (f) => Object.hasOwn(files, f) || keys.some((k) => k.startsWith(f + "/")),
    envNames: ["DATABASE_URL", "PORT"],
    scripts: ["dev", "test", "start", "lint"],
    ...extra,
  };
}

const ENV_TABLE = "| Name | Default |\n| --- | --- |\n| `DATABASE_URL` | x |\n| `PORT` | y |\n";
const DEV_TEXT = "# Dev\n\n```bash\nnpm test\nnpm start\n```\n\nUse `npm run dev` and `npm run lint`.\n";

/** A repository that passes every check. */
function good(): Files {
  const files: Files = { LICENSE: "MIT\n", "README.md": "# App\n\nShort.\n", "CONTRIBUTING.md": "# Contributing\n" };
  for (const lang of ["hu", "en"]) {
    for (const chapter of CHAPTERS) {
      let body = "# Title\n\n## Section\n\n### Part\n";
      if (chapter === "3-operations.md") body += "\n" + ENV_TABLE;
      if (chapter === "4-development.md") body = DEV_TEXT;
      files[`docs/${lang}/${chapter}`] = body;
    }
  }
  files["docs/reference-slice.md"] = "# Slice\n";
  return files;
}

const NO_PENDING: PendingScript[] = [];
const check = (files: Files, extra: Partial<DocsRepo> = {}, pending: PendingScript[] = NO_PENDING) =>
  checkDocs(repoOf(files, extra), pending);
const texts = (files: Files, extra: Partial<DocsRepo> = {}, pending: PendingScript[] = NO_PENDING) =>
  check(files, extra, pending).errors.map((e) => `${e.file}: ${e.message}`);
const only = (files: Files, extra: Partial<DocsRepo> = {}, pending: PendingScript[] = NO_PENDING) => {
  const t = texts(files, extra, pending);
  expect(t).toHaveLength(1);
  return t[0];
};

describe("the fixture itself", () => {
  it("passes every check with no information line", () => {
    expect(check(good())).toEqual({ errors: [], info: [] });
  });
});

describe("headings and slugs", () => {
  it("reads the level and the text, outside code fences only", () => {
    const text =
      "# One\n\ntext\n\n```bash\n# a comment, not a heading\n```\n\n~~~\n# also not\n~~~\n\n## Two ##\n#nospace\n####### seven\n";
    expect(headings(text)).toEqual([
      { level: 1, text: "One" },
      { level: 2, text: "Two" },
    ]);
  });

  it("closes a fence only with the same character and at least the same length", () => {
    // the ~~~ inside the ``` fence does not close it, so the heading after it is still inside; the longer closer does close it
    expect(headings("```\n~~~\n# inside\n```\n# outside\n")).toEqual([{ level: 1, text: "outside" }]);
    expect(headings("````\n```\n# inside\n````\n# outside\n")).toEqual([{ level: 1, text: "outside" }]);
    expect(headings("```\n# never closed\n")).toEqual([]);
  });

  it("takes up to three spaces in front, not four, and reads CRLF text", () => {
    expect(headings("   ### three\n    #### four\n")).toEqual([{ level: 3, text: "three" }]);
    expect(headings("# A\r\n\r\n## B\r\n")).toEqual([
      { level: 1, text: "A" },
      { level: 2, text: "B" },
    ]);
  });

  it("makes the slug the way github-slugger does", () => {
    expect(slugs("# Hová kerülnek az adataid?\n# Környezeti változók (opcionális)\n# A & B\n# Where `is` it?\n")).toEqual([
      "hová-kerülnek-az-adataid",
      "környezeti-változók-opcionális",
      "a--b",
      "where-is-it",
    ]);
  });

  it("does not trim after deleting characters: an emoji heading starts with a hyphen", () => {
    expect(slugs("### 🇭🇺 Magyarul\n### 🇬🇧 English\n")).toEqual(["-magyarul", "-english"]);
  });

  it("numbers a repeated slug in the order of the headings, and skips a number a heading already has", () => {
    expect(slugs("## Windows\n## Windows\n## Windows\n")).toEqual(["windows", "windows-1", "windows-2"]);
    expect(slugs("## x\n## x-1\n## x\n")).toEqual(["x", "x-1", "x-2"]);
  });
});

describe("the helpers", () => {
  it("counts lines along the newlines, without the empty piece after a final newline", () => {
    expect(lineCount("")).toBe(0);
    expect(lineCount("a")).toBe(1);
    expect(lineCount("a\n")).toBe(1);
    expect(lineCount("a\nb\n")).toBe(2);
    expect(lineCount("a\nb")).toBe(2);
    expect(lineCount("a\r\nb\r\n")).toBe(2);
    expect(lineCount("\n")).toBe(1);
  });

  it("names a script only as `npm run <name>` with no name character after it", () => {
    expect(namesScript("npm run test:coverage", "test")).toBe(false);
    expect(namesScript("npm run test:coverage", "test:coverage")).toBe(true);
    expect(namesScript("npm run lint:fix", "lint")).toBe(false);
    expect(namesScript("npm run lint", "lint")).toBe(true);
    expect(namesScript("run `npm run lint`.", "lint")).toBe(true);
    expect(namesScript("npm run lint\n", "lint")).toBe(true);
    expect(namesScript("npm run db:*", "db:backup")).toBe(false);
    expect(namesScript("npm run format:check", "format")).toBe(false);
  });

  it("accepts `npm test` and `npm start` for test and start only", () => {
    expect(namesScript("npm test", "test")).toBe(true);
    expect(namesScript("npm start", "start")).toBe(true);
    expect(namesScript("npm test:coverage", "test")).toBe(false);
    expect(namesScript("npm testing", "test")).toBe(false);
    expect(namesScript("npm lint", "lint")).toBe(false);
  });

  it("reads the names of the ENV_VARS block and nothing else", () => {
    const src =
      'type T = { name: string };\nexport const ENV_VARS = [\n  { name: "A_B", owner: "app" },\n  { name: "C1" },\n];\nconst x = { name: "OTHER" };\n';
    expect(extractEnvNames(src)).toEqual(["A_B", "C1"]);
    expect(extractEnvNames("const x = [{ name: 'A' }];")).toEqual([]);
  });

  it("reads the names the same way the real list has them (the extraction cannot drift from src/config/env.ts silently)", () => {
    const names = extractEnvNames(fs.readFileSync(path.join(ROOT, "src/config/env.ts"), "utf8"));
    expect(names.length).toBeGreaterThan(0);
    expect(names).toEqual(ENV_VARS.map((v) => v.name));
  });
});

describe("C1: chapters and heading structure", () => {
  it("fails for a chapter file that is missing in one language, and names it", () => {
    const f = good();
    delete f["docs/en/6-release.md"];
    expect(only(f)).toBe("docs/en/6-release.md: chapter file is missing");
  });

  it("fails for a missing language folder", () => {
    const f = good();
    for (const k of Object.keys(f)) if (k.startsWith("docs/en/")) delete f[k];
    const t = texts(f);
    expect(t).toContain("docs/en: the language folder is missing");
  });

  it("fails for a file that is in one language folder only", () => {
    const f = good();
    f["docs/hu/7-extra.md"] = "# x\n";
    expect(only(f)).toBe("docs/hu/7-extra.md: there is no docs/en/7-extra.md: a chapter must exist in both languages");
  });

  it("checks the structure of an extra chapter that is in both folders, and passes it when it matches", () => {
    const f = good();
    f["docs/hu/7-extra.md"] = "# x\n## y\n";
    f["docs/en/7-extra.md"] = "# x\n## y\n";
    expect(texts(f)).toEqual([]);
    f["docs/en/7-extra.md"] = "# x\n### y\n";
    expect(only(f)).toContain("docs/hu/7-extra.md: heading structure differs");
  });

  it("names the first differing heading and both headings", () => {
    const f = good();
    f["docs/en/2-features.md"] = "# Title\n\n### Section\n\n### Part\n";
    expect(only(f)).toBe(
      'docs/hu/2-features.md: heading structure differs from docs/en/2-features.md at heading 2: hu has "## Section", en has "### Section"',
    );
  });

  it("names a heading that one side lacks", () => {
    const f = good();
    f["docs/en/2-features.md"] = "# Title\n\n## Section\n";
    expect(only(f)).toBe(
      'docs/hu/2-features.md: heading structure differs from docs/en/2-features.md at heading 3: hu has "### Part", en has "(no heading)"',
    );
  });

  it("reports one problem per file pair, not one per heading", () => {
    const f = good();
    f["docs/en/2-features.md"] = "## a\n## b\n## c\n";
    expect(texts(f)).toHaveLength(1);
  });

  it("does not compare the heading text, only the level", () => {
    const f = good();
    f["docs/en/2-features.md"] = "# Totally\n\n## Different\n\n### Words\n";
    expect(texts(f)).toEqual([]);
  });

  it("does not count a # line inside a ``` or ~~~ fence as a heading", () => {
    const f = good();
    f["docs/hu/2-features.md"] = "# Title\n\n```bash\n# a comment\n```\n\n~~~\n# another\n~~~\n\n## Section\n\n### Part\n";
    expect(texts(f)).toEqual([]);
  });
});

describe("C2: the environment table", () => {
  it("fails for a variable without a row, in the language that lacks it", () => {
    const f = good();
    f["docs/hu/3-operations.md"] = f["docs/hu/3-operations.md"].replace("| `PORT` | y |\n", "");
    expect(only(f)).toBe("docs/hu/3-operations.md: ENV_VARS has PORT, the environment table has no row for it");
  });

  it("fails for a row that is not in ENV_VARS any more", () => {
    const f = good();
    f["docs/en/3-operations.md"] += "| `OLD_NAME` | z |\n";
    expect(only(f)).toBe("docs/en/3-operations.md: the environment table has a row for OLD_NAME, which is not in ENV_VARS");
  });

  it("fails for an unknown name in capitals, also a typo of a real one", () => {
    const f = good();
    f["docs/en/3-operations.md"] = f["docs/en/3-operations.md"].replace("`PORT`", "`PROT`");
    const t = texts(f);
    expect(t).toContain("docs/en/3-operations.md: ENV_VARS has PORT, the environment table has no row for it");
    expect(t).toContain("docs/en/3-operations.md: the environment table has a row for PROT, which is not in ENV_VARS");
  });

  it("does not read a first cell that is not a name in capitals, or a row inside a fence", () => {
    const f = good();
    f["docs/en/3-operations.md"] += "| `lowercase` | x |\n| `docs:check` | x |\n\n```\n| `FENCED` | x |\n```\n";
    expect(texts(f)).toEqual([]);
  });

  it("fails when there is no table at all", () => {
    const f = good();
    f["docs/hu/3-operations.md"] = "# Title\n\n## Section\n\n### Part\n";
    expect(only(f)).toBe("docs/hu/3-operations.md: no environment table found (a table whose first cells are `NAME` in capitals)");
  });

  it("does not need the same order", () => {
    const f = good();
    f["docs/en/3-operations.md"] = "# Title\n\n## Section\n\n### Part\n\n| Name |\n| --- |\n| `PORT` |\n| `DATABASE_URL` |\n";
    expect(texts(f)).toEqual([]);
  });

  it("fails when ENV_VARS gives no name at all (the form of the list changed)", () => {
    expect(only(good(), { envNames: [] })).toBe("src/config/env.ts: no variable name found in ENV_VARS (did the form of the list change?)");
  });
});

describe("C3: the npm scripts in the development chapter", () => {
  it("fails for a script one language does not name, and only that language", () => {
    const f = good();
    f["docs/en/4-development.md"] = DEV_TEXT.replace("`npm run lint`", "the linter");
    expect(only(f)).toBe('docs/en/4-development.md: the npm script "lint" is not named (npm run lint)');
  });

  it("does not take `npm run test:coverage` for naming `test`, nor `npm test` for naming `test:coverage`", () => {
    const f = good();
    f["docs/hu/4-development.md"] = "npm run test:coverage\nnpm start\nnpm run dev\nnpm run lint\n";
    f["docs/en/4-development.md"] = "npm test\nnpm start\nnpm run dev\nnpm run lint\n";
    const t = texts(f, { scripts: ["dev", "test", "test:coverage", "start", "lint"] });
    expect(t).toEqual([
      'docs/hu/4-development.md: the npm script "test" is not named (npm run test)',
      'docs/en/4-development.md: the npm script "test:coverage" is not named (npm run test:coverage)',
    ]);
  });

  it("counts a name in a code block, in a code span and in prose alike", () => {
    const f = good();
    f["docs/en/4-development.md"] = "# Dev\n\n```\nnpm test\nnpm run dev\n```\nand npm start, also `npm run lint`\n";
    expect(texts(f)).toEqual([]);
  });

  it("fails for an `npm run X` in any chapter that is not a script, and names the file", () => {
    const f = good();
    f["docs/en/5-troubleshooting.md"] += "\nRun `npm run nope`.\n";
    expect(only(f)).toBe('docs/en/5-troubleshooting.md: "npm run nope" is not a script of package.json');
  });

  it("checks both languages separately in that direction too", () => {
    const f = good();
    f["docs/hu/2-features.md"] += "\nnpm run nope-hu\n";
    f["docs/en/6-release.md"] += "\nnpm run nope-en\n";
    expect(texts(f)).toEqual([
      'docs/hu/2-features.md: "npm run nope-hu" is not a script of package.json',
      'docs/en/6-release.md: "npm run nope-en" is not a script of package.json',
    ]);
  });

  it("accepts a glob when at least one script has the prefix, and fails when none has", () => {
    const f = good();
    f["docs/hu/3-operations.md"] += "\nA `npm run db:*` parancsok.\n";
    expect(texts(f, { scripts: ["dev", "test", "start", "lint", "db:backup"] })).toEqual([
      'docs/hu/4-development.md: the npm script "db:backup" is not named (npm run db:backup)',
      'docs/en/4-development.md: the npm script "db:backup" is not named (npm run db:backup)',
    ]);
    expect(only(f)).toBe('docs/hu/3-operations.md: "npm run db:*" matches no script of package.json');
  });
});

describe("C3 and C4: the scripts that D3 documents", () => {
  const pending = (...names: string[]): PendingScript[] => names.map((name) => ({ name, reason: "documented by D3" }));
  const withExtra = { scripts: ["dev", "test", "start", "lint", "e2e"] };

  it("does not fail for a pending script that no language names, and says so with both languages", () => {
    const r = check(good(), withExtra, pending("e2e"));
    expect(r.errors).toEqual([]);
    expect(r.info).toEqual(["not yet documented, allowed until D3 (language that lacks it): e2e (hu, en)"]);
  });

  it("allows a pending script that one language names, and says which language lacks it", () => {
    const f = good();
    f["docs/en/4-development.md"] += "\nnpm run e2e\n";
    const r = check(f, withExtra, pending("e2e"));
    expect(r.errors).toEqual([]);
    expect(r.info).toEqual(["not yet documented, allowed until D3 (language that lacks it): e2e (hu)"]);
  });

  it("fails for a script that is NOT on the list and is named in one language only, for the other language", () => {
    const f = good();
    f["docs/en/4-development.md"] += "\nnpm run e2e\n";
    expect(only(f, withExtra)).toBe('docs/hu/4-development.md: the npm script "e2e" is not named (npm run e2e)');
  });

  it("fails for a name on the list that is not a script of package.json (the list only shrinks)", () => {
    const t = texts(good(), {}, pending("gone"));
    expect(t).toEqual(['scripts/docs-check.mjs: PENDING_D3 lists "gone", which is not a script of package.json: remove it from the list']);
  });

  it("fails for a name on the list that both languages already name (the list only shrinks)", () => {
    const f = good();
    f["docs/hu/4-development.md"] += "\nnpm run e2e\n";
    f["docs/en/4-development.md"] += "\nnpm run e2e\n";
    expect(only(f, withExtra, pending("e2e"))).toBe(
      'scripts/docs-check.mjs: PENDING_D3 lists "e2e", which both 4-development.md files already name: remove it from the list',
    );
  });

  it("prints nothing when the list is empty", () => {
    expect(check(good()).info).toEqual([]);
  });
});

describe("C5: relative links and anchors", () => {
  const linked = (hu: string, en = hu): Files => {
    const f = good();
    f["docs/hu/2-features.md"] += "\n" + hu + "\n";
    f["docs/en/2-features.md"] += "\n" + en + "\n";
    return f;
  };

  it("passes a link to an existing file, a folder and a file of another type", () => {
    const f = linked("[a](1-install.md) [b](../reference-slice.md) [c](../hu/) [d](../../LICENSE) [e](../../README.md)");
    expect(texts(f)).toEqual([]);
  });

  it("fails for a missing file, from the file that holds the link, with the resolved path", () => {
    const f = good();
    f["docs/hu/2-features.md"] += "\n[x](missing.md)\n";
    expect(only(f)).toBe('docs/hu/2-features.md: the link "missing.md" points to docs/hu/missing.md, which does not exist');
  });

  it("resolves the path against the file that holds the link", () => {
    const f = good();
    f["README.md"] += "\n[a](docs/hu/1-install.md) [b](1-install.md)\n";
    expect(only(f)).toBe('README.md: the link "1-install.md" points to 1-install.md, which does not exist');
  });

  it("passes an anchor that is a heading of the target, also the same file, also with an accent or percent-encoded", () => {
    const f = linked("[a](1-install.md#title) [b](#section) [c](#part) [d](../hu/3-operations.md#section)");
    f["docs/hu/1-install.md"] += "\n## Hová kerülnek az adataid?\n";
    f["docs/en/1-install.md"] += "\n## Hová kerülnek az adataid?\n";
    f["docs/hu/2-features.md"] += "\n[e](1-install.md#hová-kerülnek-az-adataid) [f](1-install.md#hov%C3%A1-ker%C3%BClnek-az-adataid)\n";
    expect(texts(f)).toEqual([]);
  });

  it("fails for an anchor that is not a heading, and does not fold the case", () => {
    const f = good();
    f["docs/hu/2-features.md"] += "\n[a](1-install.md#nope)\n";
    expect(only(f)).toBe('docs/hu/2-features.md: the link "1-install.md#nope" has an anchor that is not a heading of docs/hu/1-install.md');
    const g = good();
    g["docs/hu/2-features.md"] += "\n[a](1-install.md#Title)\n";
    expect(only(g)).toContain('"1-install.md#Title" has an anchor that is not a heading');
  });

  it("fails for the same anchor without the accent", () => {
    const f = good();
    f["docs/hu/1-install.md"] += "\n## Mentés\n";
    f["docs/en/1-install.md"] += "\n## Backup\n";
    f["docs/hu/2-features.md"] += "\n[ok](1-install.md#mentés) [bad](1-install.md#mentes)\n";
    expect(only(f)).toContain('"1-install.md#mentes" has an anchor that is not a heading');
  });

  it("numbers a repeated heading: #...-1 passes, #...-2 does not exist (a positive and a negative control)", () => {
    const dup = "\n## Windows\n\n## Windows\n";
    const f = good();
    f["docs/hu/1-install.md"] += dup;
    f["docs/en/1-install.md"] += dup;
    f["docs/hu/2-features.md"] += "\n[a](1-install.md#windows) [b](1-install.md#windows-1)\n";
    expect(texts(f)).toEqual([]);
    f["docs/hu/2-features.md"] += "\n[c](1-install.md#windows-2)\n";
    expect(only(f)).toBe(
      'docs/hu/2-features.md: the link "1-install.md#windows-2" has an anchor that is not a heading of docs/hu/1-install.md',
    );
  });

  it("gives an emoji heading the slug with the leading hyphen", () => {
    const f = good();
    f["docs/hu/6-release.md"] += "\n### 🇭🇺 Magyarul\n";
    f["docs/en/6-release.md"] += "\n### 🇬🇧 English\n";
    f["docs/hu/2-features.md"] += "\n[a](6-release.md#-magyarul)\n";
    expect(texts(f)).toEqual([]);
    f["docs/hu/2-features.md"] += "\n[b](6-release.md#magyarul)\n";
    expect(only(f)).toContain('"6-release.md#magyarul" has an anchor that is not a heading');
  });

  it("fails for an anchor on a file that is not markdown, and on a folder", () => {
    const f = good();
    f["docs/hu/2-features.md"] += "\n[a](../../LICENSE#x) [b](../hu/#x)\n";
    expect(texts(f)).toEqual([
      'docs/hu/2-features.md: the link "../../LICENSE#x" has an anchor on a non-markdown target (LICENSE)',
      'docs/hu/2-features.md: the link "../hu/#x" has an anchor on a non-markdown target (docs/hu)',
    ]);
  });

  it("fails for a path that leaves the repository", () => {
    const f = good();
    f["README.md"] += "\n[a](../outside.md)\n";
    expect(only(f)).toBe('README.md: the link "../outside.md" points outside the repository');
  });

  it("does not look at external links, mailto, a code fence, a code span or an image", () => {
    const f = linked(
      "[a](https://example.com/x#y) [b](mailto:x@example.invalid) `[c](missing.md)`\n\n```md\n[d](missing.md#x)\n```\n\n![e](missing.png)",
    );
    expect(texts(f)).toEqual([]);
  });

  it("reads a link with a title", () => {
    const f = good();
    f["docs/hu/2-features.md"] += '\n[a](missing.md "the title")\n';
    expect(only(f)).toContain('the link "missing.md" points to docs/hu/missing.md');
  });

  it("checks the README, CONTRIBUTING.md, the chapters and the files at the root of docs/ (nested folders too)", () => {
    const f = good();
    f["README.md"] += "\n[a](gone-1.md)\n";
    f["CONTRIBUTING.md"] += "\n[a](gone-2.md)\n";
    f["docs/reference-slice.md"] += "\n[a](gone-3.md)\n";
    f["docs/hu/deep/note.md"] = "[a](gone-4.md)\n";
    const t = texts(f);
    expect(t).toHaveLength(4);
    expect(t.map((x) => x.split(":")[0])).toEqual(["README.md", "CONTRIBUTING.md", "docs/hu/deep/note.md", "docs/reference-slice.md"]);
  });

  it("is quiet when README.md or CONTRIBUTING.md does not exist (only the README length is required)", () => {
    const f = good();
    delete f["CONTRIBUTING.md"];
    expect(texts(f)).toEqual([]);
  });
});

describe("C6: the README length", () => {
  const readme = (n: number, finalNewline: boolean) =>
    Array.from({ length: n }, (_, i) => `line ${i + 1}`).join("\n") + (finalNewline ? "\n" : "");

  it("keeps the limit at 180", () => {
    expect(README_MAX_LINES).toBe(180);
  });

  it.each([true, false])("passes 180 lines and fails 181 (final newline: %s)", (finalNewline) => {
    const f = good();
    f["README.md"] = readme(180, finalNewline);
    expect(texts(f)).toEqual([]);
    f["README.md"] = readme(181, finalNewline);
    expect(only(f)).toBe("README.md: 181 lines, at most 180 are allowed");
  });

  it("fails for a README that is missing", () => {
    const f = good();
    delete f["README.md"];
    expect(only(f)).toBe("README.md: the README is missing");
  });
});

describe("the real repository", () => {
  it("has no problem and says so only with the pending scripts line", () => {
    const r = checkDocs(fsRepo(ROOT));
    expect(r.errors).toEqual([]);
    expect(r.info).toHaveLength(PENDING_D3.length > 0 ? 1 : 0);
  });

  it("keeps PENDING_D3 to real scripts, each once, each with a reason", () => {
    const scripts = Object.keys(JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).scripts);
    const names = PENDING_D3.map((p) => p.name);
    expect(new Set(names).size).toBe(names.length);
    for (const p of PENDING_D3) {
      expect(scripts).toContain(p.name);
      expect(p.reason).not.toBe("");
    }
  });

  it("reads the same variable names as the real ENV_VARS and every script of package.json", () => {
    const repo = fsRepo(ROOT);
    expect(repo.envNames).toEqual(ENV_VARS.map((v) => v.name));
    expect(repo.scripts).toEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).scripts));
  });
});

describe("the disk reader and the command", () => {
  const SCRIPT = path.resolve(import.meta.dirname, "../scripts/docs-check.mjs");
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });

  // The top-level folders that are build output, installed packages or data, not part of the tree the links point into.
  const NOT_COPIED = new Set(["node_modules", ".next", ".git", "coverage", "dist", "runtime", "data", "backups"]);

  /** A scratch copy of the repository (without the folders above), so every link that works in the real one works in the copy. */
  function scratch(): string {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "docs-check-")));
    dirs.push(dir);
    fs.cpSync(ROOT, dir, { recursive: true, filter: (src) => !NOT_COPIED.has(path.relative(ROOT, src).split(path.sep)[0]) });
    return dir;
  }

  const run = (args: string[]) => {
    const r = spawnSync("node", [SCRIPT, ...args], { encoding: "utf8" });
    return { code: r.status, out: r.stdout, err: r.stderr };
  };

  it("fsRepo reads a file, a folder, an existing and a missing path", () => {
    const dir = scratch();
    const repo = fsRepo(dir);
    expect(repo.read("LICENSE")).toContain("MIT");
    expect(repo.read("docs")).toBeNull(); // a folder is not a file
    expect(repo.read("no/such/file")).toBeNull();
    expect(repo.readdir("docs")).toEqual(expect.arrayContaining(["hu", "en", "reference-slice.md"]));
    expect(repo.readdir("LICENSE")).toBeNull(); // a file is not a folder
    expect(repo.readdir("no/such")).toBeNull();
    expect(repo.exists("docs/hu")).toBe(true);
    expect(repo.exists("LICENSE")).toBe(true);
    expect(repo.exists("docs/nope")).toBe(false);
  });

  it("fsRepo throws a clear message for a root that is unusable", () => {
    const dir = scratch();
    expect(() => fsRepo(path.join(dir, "nowhere"))).toThrow("no repository root");
    expect(() => fsRepo(path.join(dir, "LICENSE"))).toThrow("no repository root");
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), "docs-check-empty-"));
    dirs.push(empty);
    expect(() => fsRepo(empty)).toThrow("no package.json");
    fs.writeFileSync(path.join(empty, "package.json"), "{ not json");
    expect(() => fsRepo(empty)).toThrow("not valid JSON");
    fs.writeFileSync(path.join(empty, "package.json"), "{}");
    expect(() => fsRepo(empty)).toThrow("no src/config/env.ts");
  });

  describe("main", () => {
    const call = (argv: string[], makeRepo: (root: string) => DocsRepo, pending: PendingScript[] = NO_PENDING) => {
      const out: string[] = [];
      const err: string[] = [];
      const roots: string[] = [];
      const code = main(
        argv,
        "/default/root",
        (root) => {
          roots.push(root);
          return makeRepo(root);
        },
        { log: (l) => out.push(l), error: (l) => err.push(l) },
        pending,
      );
      return { code, out, err, roots };
    };

    it("exits 0 and says ok when nothing is wrong, with the default root when there is no argument", () => {
      const r = call([], () => repoOf(good()));
      expect(r.code).toBe(0);
      expect(r.out).toEqual(["docs check: ok"]);
      expect(r.err).toEqual([]);
      expect(r.roots).toEqual(["/default/root"]);
    });

    it("uses the root of the argument", () => {
      expect(call(["/somewhere"], () => repoOf(good())).roots).toEqual(["/somewhere"]);
    });

    it("exits 1 and prints every problem as `file: message`, then the count", () => {
      const f = good();
      delete f["docs/en/6-release.md"];
      f["README.md"] = Array.from({ length: 181 }, () => "x").join("\n");
      const r = call([], () => repoOf(f));
      expect(r.code).toBe(1);
      expect(r.err).toEqual([
        "docs/en/6-release.md: chapter file is missing",
        "README.md: 181 lines, at most 180 are allowed",
        "docs check: 2 problem(s)",
      ]);
      expect(r.out).toEqual([]);
    });

    it("prints the information line before the verdict, and a script that is not on the list still fails", () => {
      const pending = [{ name: "e2e", reason: "documented by D3" }];
      const ok = call([], () => repoOf(good(), { scripts: ["dev", "test", "start", "lint", "e2e"] }), pending);
      expect(ok.code).toBe(0);
      expect(ok.out).toEqual(["docs check: not yet documented, allowed until D3 (language that lacks it): e2e (hu, en)", "docs check: ok"]);
      const bad = call([], () => repoOf(good(), { scripts: ["dev", "test", "start", "lint", "zzz"] }), pending);
      expect(bad.code).toBe(1);
      expect(bad.err[0]).toBe('docs/hu/4-development.md: the npm script "zzz" is not named (npm run zzz)');
    });

    it("hands the real PENDING_D3 to the check by default: it is empty, so a good repository gives 0 and no informational line", () => {
      const out: string[] = [];
      const err: string[] = [];
      const code = main([], "/r", () => repoOf(good()), { log: (l) => out.push(l), error: (l) => err.push(l) });
      expect(code).toBe(0);
      expect(err).toEqual([]);
      expect(out).toEqual(["docs check: ok"]);
    });

    it("with the real PENDING_D3 by default, a script that no chapter names fails: nothing is allowed to be undocumented any more", () => {
      const out: string[] = [];
      const err: string[] = [];
      // `test:coverage` was on the list before D3: the first of the names it would be allowed to leave out
      const repo = () => repoOf(good(), { scripts: ["dev", "test", "start", "lint", "test:coverage"] });
      const code = main([], "/r", repo, { log: (l) => out.push(l), error: (l) => err.push(l) });
      expect(code).toBe(1);
      expect(err[0]).toBe('docs/hu/4-development.md: the npm script "test:coverage" is not named (npm run test:coverage)');
      expect(out).toEqual([]);
    });

    it("exits 2 for more than one argument, without reading anything", () => {
      const r = call(["a", "b"], () => repoOf(good()));
      expect(r.code).toBe(2);
      expect(r.err[0]).toContain("usage");
      expect(r.roots).toEqual([]);
    });

    it("exits 2 with the reason when the repository cannot be read", () => {
      const r = call([], () => {
        throw new Error("no repository root at /x");
      });
      expect(r.code).toBe(2);
      expect(r.err).toEqual(["docs check: no repository root at /x"]);
    });
  });

  it("the command exits 0 on the real repository", () => {
    const r = run([]);
    expect(r.code).toBe(0);
    expect(r.out).toContain("docs check: ok");
    expect(r.err).toBe("");
  });

  it("the command exits 1 on a scratch copy with a broken document, and names the file", () => {
    const dir = scratch();
    fs.rmSync(path.join(dir, "docs/en/6-release.md"));
    const r = run([dir]);
    expect(r.code).toBe(1);
    expect(r.err).toContain("docs/en/6-release.md: chapter file is missing");
    expect(r.err).toContain("problem(s)");
  });

  it("the command exits 0 on an untouched scratch copy (the copy itself is sound)", () => {
    expect(run([scratch()]).code).toBe(0);
  });

  it("the command exits 2 for a root that does not exist and for two arguments", () => {
    const missing = run([path.join(os.tmpdir(), "docs-check-no-such-root")]);
    expect(missing.code).toBe(2);
    expect(missing.err).toContain("no repository root");
    expect(run(["a", "b"]).code).toBe(2);
  });

  it("the command does not write into the repository it reads", () => {
    const dir = scratch();
    const before = fs.readdirSync(dir, { recursive: true }).sort();
    run([dir]);
    expect(fs.readdirSync(dir, { recursive: true }).sort()).toEqual(before);
  });
});
