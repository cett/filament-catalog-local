// The documentation check of the CI (`npm run docs:check`, a step of the checks job in .github/workflows/ci.yml).
//
// It fails when the two-language documentation drifts away from the code: the chapters and their heading structure, the npm
// scripts named in 4-development.md, the environment table of 3-operations.md, the relative links and their anchors, and the
// length of the README. checkDocs is a pure function over a small reader interface (a `repo`, see fsRepo for the real one and
// the tests for an in-memory one); the main part at the bottom only reads the disk, prints the problems and sets the exit code.
// It starts no other command and writes nothing. No dependency: it must run before anything else is built.
//
// Exit codes (main): 0 no problem, 1 at least one problem, 2 wrong usage (no repository root, or a file the check needs is
// unreadable).
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const LANGS = ["hu", "en"];

// The six chapters every language folder must hold. A chapter that is in both folders and is not in this list is checked too
// (the structure must still match), a file that is in one folder only is a problem.
export const CHAPTERS = ["1-install.md", "2-features.md", "3-operations.md", "4-development.md", "5-troubleshooting.md", "6-release.md"];

// The README stays a front page. The number is the lines of the file counted along the newlines, without the empty piece
// after a final newline (what `wc -l` shows for a file that ends with a newline): 180 passes, 181 does not.
export const README_MAX_LINES = 180;

// npm scripts that 4-development.md does not name yet. The development chapter is rewritten by slice D3, which names them and
// empties this list; until then C3 does not fail for them and prints one informational line. The list can only SHRINK: a name
// that is not a script of package.json, or a script that both languages already name, is a problem of its own (C4), so the
// slice that documents a script must take it off the list.
export const PENDING_D3 = [
  { name: "test:coverage", reason: "documented by D3" },
  { name: "tuttirial:dump", reason: "documented by D3" },
  { name: "db:generate", reason: "documented by D3" },
  { name: "db:migrate", reason: "documented by D3" },
  { name: "db:seed", reason: "documented by D3" },
  { name: "db:backup", reason: "documented by D3" },
  { name: "db:restore", reason: "documented by D3" },
  { name: "format", reason: "documented by D3" },
  { name: "format:check", reason: "documented by D3" },
  { name: "e2e", reason: "documented by D3" },
];

const DEVELOPMENT = "4-development.md";
const OPERATIONS = "3-operations.md";
const PENDING_FILE = "scripts/docs-check.mjs";
const ENV_FILE = "src/config/env.ts";

const lines = (text) => text.split(/\r?\n/);

/** The same text with every line inside a code fence replaced by an empty line (the line numbers stay). */
function outsideFences(text) {
  // A fence opens with three or more backticks or tildes (up to three spaces in front) and closes with a line of the SAME
  // character, at least as long, and nothing else on it. An unclosed fence runs to the end of the text.
  let open = null;
  return lines(text)
    .map((line) => {
      if (open === null) {
        const m = /^ {0,3}(`{3,}|~{3,})/.exec(line);
        if (m) open = { ch: m[1][0], len: m[1].length };
        return m ? "" : line;
      }
      const close = new RegExp("^ {0,3}\\" + open.ch + "{" + open.len + ",}[ \\t]*$");
      if (close.test(line)) open = null;
      return "";
    })
    .join("\n");
}

/** The `#` headings outside code fences: [{ level, text }]. */
export function headings(text) {
  const out = [];
  for (const line of lines(outsideFences(text))) {
    const m = /^ {0,3}(#{1,6})[ \t]+(.+?)[ \t]*$/.exec(line);
    if (m) out.push({ level: m[1].length, text: m[2].replace(/[ \t]+#+$/, "") });
  }
  return out;
}

/**
 * The anchors of the headings, by the rule of github-slugger (taken from that algorithm, not measured on GitHub here): lowercase,
 * backticks dropped, every character but letters, marks, numbers, `_`, `-` and the space deleted, each space becomes `-`, NO
 * trimming afterwards (a heading that starts with an emoji gives a slug that starts with `-`). A repeated slug gets `-1`,
 * `-2`, ... in the order of the headings.
 */
export function slugs(text) {
  const used = new Map();
  return headings(text).map(({ text: title }) => {
    const base = title
      .toLowerCase()
      .replace(/`/g, "")
      .replace(/[^\p{L}\p{M}\p{N}_ -]/gu, "")
      .replace(/ /g, "-");
    let slug = base;
    while (used.has(slug)) {
      used.set(base, used.get(base) + 1);
      slug = base + "-" + used.get(base);
    }
    used.set(slug, 0);
    return slug;
  });
}

/** The names of the variables listed in the ENV_VARS array of src/config/env.ts, read from the text (a .mjs cannot import TypeScript). */
export function extractEnvNames(envSource) {
  const start = envSource.indexOf("export const ENV_VARS");
  if (start < 0) return [];
  const end = envSource.indexOf("\n];", start);
  const block = envSource.slice(start, end < 0 ? undefined : end);
  return [...block.matchAll(/\bname:\s*"([A-Z][A-Z0-9_]*)"/g)].map((m) => m[1]);
}

/** True when the text names the script: `npm run <name>` with no name character after it (`test` is not found in `test:coverage`). */
export function namesScript(text, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (new RegExp("npm run " + escaped + "(?![\\w:-])").test(text)) return true;
  if (name === "test" || name === "start") return new RegExp("npm " + name + "(?![\\w:-])").test(text);
  return false;
}

/** The lines of a text, counted along the newlines without the empty piece after a final newline. */
export function lineCount(text) {
  if (text === "") return 0;
  const parts = text.split(/\r?\n/);
  if (parts[parts.length - 1] === "") parts.pop();
  return parts.length;
}

const heading = (h) => (h ? "#".repeat(h.level) + " " + h.text : "(no heading)");

// C1: the chapter files and the heading structure.
function checkStructure(repo, errors) {
  const names = {};
  for (const lang of LANGS) {
    const entries = repo.readdir("docs/" + lang);
    if (entries === null) {
      errors.push({ file: "docs/" + lang, message: "the language folder is missing" });
      names[lang] = [];
      continue;
    }
    names[lang] = entries.filter((n) => n.endsWith(".md")).sort();
    for (const chapter of CHAPTERS) {
      if (!names[lang].includes(chapter)) errors.push({ file: `docs/${lang}/${chapter}`, message: "chapter file is missing" });
    }
  }
  const [a, b] = LANGS;
  for (const [from, to] of [
    [a, b],
    [b, a],
  ]) {
    for (const name of names[from]) {
      if (!names[to].includes(name) && !CHAPTERS.includes(name)) {
        errors.push({ file: `docs/${from}/${name}`, message: `there is no docs/${to}/${name}: a chapter must exist in both languages` });
      }
    }
  }
  for (const name of names[a].filter((n) => names[b].includes(n))) {
    const ha = headings(repo.read(`docs/${a}/${name}`) ?? "");
    const hb = headings(repo.read(`docs/${b}/${name}`) ?? "");
    const n = Math.max(ha.length, hb.length);
    for (let i = 0; i < n; i++) {
      if (ha[i]?.level !== hb[i]?.level) {
        errors.push({
          file: `docs/${a}/${name}`,
          message: `heading structure differs from docs/${b}/${name} at heading ${i + 1}: ${a} has "${heading(ha[i])}", ${b} has "${heading(hb[i])}"`,
        });
        break;
      }
    }
  }
}

// C2: the environment table of the operations chapter against ENV_VARS.
function checkEnvTable(repo, errors) {
  if (repo.envNames.length === 0) {
    errors.push({ file: ENV_FILE, message: "no variable name found in ENV_VARS (did the form of the list change?)" });
    return;
  }
  for (const lang of LANGS) {
    const file = `docs/${lang}/${OPERATIONS}`;
    const text = repo.read(file);
    if (text === null) continue; // C1 reports the missing chapter
    const rows = [...outsideFences(text).matchAll(/^\| `([A-Z][A-Z0-9_]*)` \|/gm)].map((m) => m[1]);
    if (rows.length === 0) {
      errors.push({ file, message: "no environment table found (a table whose first cells are `NAME` in capitals)" });
      continue;
    }
    for (const name of repo.envNames) {
      if (!rows.includes(name)) errors.push({ file, message: `ENV_VARS has ${name}, the environment table has no row for it` });
    }
    for (const name of rows) {
      if (!repo.envNames.includes(name))
        errors.push({ file, message: `the environment table has a row for ${name}, which is not in ENV_VARS` });
    }
  }
}

// C3 and C4: the npm scripts and the docs.
function checkScripts(repo, pending, errors, info) {
  const pendingNames = pending.map((p) => p.name);
  const named = {};
  for (const lang of LANGS) {
    const text = repo.read(`docs/${lang}/${DEVELOPMENT}`);
    named[lang] = text === null ? null : (name) => namesScript(text, name);
  }
  const notYet = [];
  for (const script of repo.scripts) {
    const missing = LANGS.filter((lang) => named[lang] !== null && !named[lang](script));
    if (missing.length === 0) continue;
    if (pendingNames.includes(script)) {
      notYet.push(`${script} (${missing.join(", ")})`);
      continue;
    }
    for (const lang of missing) {
      errors.push({ file: `docs/${lang}/${DEVELOPMENT}`, message: `the npm script "${script}" is not named (npm run ${script})` });
    }
  }
  if (notYet.length > 0) info.push("not yet documented, allowed until D3 (language that lacks it): " + notYet.join(", "));

  for (const lang of LANGS) {
    const dir = "docs/" + lang;
    for (const name of (repo.readdir(dir) ?? []).filter((n) => n.endsWith(".md")).sort()) {
      const text = repo.read(`${dir}/${name}`) ?? "";
      for (const m of text.matchAll(/npm run ([\w:*-]+)/g)) {
        const ref = m[1];
        if (ref.endsWith("*")) {
          const prefix = ref.slice(0, -1);
          if (!repo.scripts.some((s) => s.startsWith(prefix))) {
            errors.push({ file: `${dir}/${name}`, message: `"npm run ${ref}" matches no script of package.json` });
          }
        } else if (!repo.scripts.includes(ref)) {
          errors.push({ file: `${dir}/${name}`, message: `"npm run ${ref}" is not a script of package.json` });
        }
      }
    }
  }

  // C4: the list only shrinks.
  for (const script of pendingNames) {
    if (!repo.scripts.includes(script)) {
      errors.push({
        file: PENDING_FILE,
        message: `PENDING_D3 lists "${script}", which is not a script of package.json: remove it from the list`,
      });
    } else if (LANGS.every((lang) => named[lang] !== null && named[lang](script))) {
      errors.push({
        file: PENDING_FILE,
        message: `PENDING_D3 lists "${script}", which both ${DEVELOPMENT} files already name: remove it from the list`,
      });
    }
  }
}

/** Every `.md` under docs/, README.md and CONTRIBUTING.md that exist, as repository paths. */
function markdownFiles(repo) {
  const out = ["README.md", "CONTRIBUTING.md"].filter((f) => repo.read(f) !== null);
  const walk = (dir) => {
    for (const name of (repo.readdir(dir) ?? []).slice().sort()) {
      const rel = dir + "/" + name;
      if (repo.readdir(rel) !== null) walk(rel);
      else if (name.endsWith(".md")) out.push(rel);
    }
  };
  walk("docs");
  return out;
}

const decode = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

// C5: the relative links and their anchors.
function checkLinks(repo, errors) {
  const slugCache = new Map();
  const slugsOf = (file) => {
    if (!slugCache.has(file)) slugCache.set(file, slugs(repo.read(file) ?? ""));
    return slugCache.get(file);
  };
  for (const file of markdownFiles(repo)) {
    // Links inside a code fence or an inline code span are text, not links; an image is not a link of this check.
    const text = outsideFences(repo.read(file) ?? "").replace(/`[^`\n]*`/g, "``");
    for (const m of text.matchAll(/(!?)\[[^\]\n]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      const [, bang, target] = m;
      if (bang === "!" || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
      const hash = target.indexOf("#");
      const rawPath = hash < 0 ? target : target.slice(0, hash);
      const anchor = hash < 0 ? "" : decode(target.slice(hash + 1));
      let dest = file;
      if (rawPath !== "") {
        dest = path.posix.normalize(path.posix.join(path.posix.dirname(file), decode(rawPath))).replace(/\/$/, "");
        if (dest.startsWith("../") || dest === "..") {
          errors.push({ file, message: `the link "${target}" points outside the repository` });
          continue;
        }
        if (!repo.exists(dest)) {
          errors.push({ file, message: `the link "${target}" points to ${dest}, which does not exist` });
          continue;
        }
      }
      if (anchor === "") continue;
      if (repo.read(dest) === null || !dest.endsWith(".md")) {
        errors.push({ file, message: `the link "${target}" has an anchor on a non-markdown target (${dest})` });
      } else if (!slugsOf(dest).includes(anchor)) {
        errors.push({ file, message: `the link "${target}" has an anchor that is not a heading of ${dest}` });
      }
    }
  }
}

// C6: the README stays short.
function checkReadme(repo, errors) {
  const text = repo.read("README.md");
  if (text === null) {
    errors.push({ file: "README.md", message: "the README is missing" });
    return;
  }
  const n = lineCount(text);
  if (n > README_MAX_LINES) errors.push({ file: "README.md", message: `${n} lines, at most ${README_MAX_LINES} are allowed` });
}

/**
 * @param {{ read(file: string): string | null, readdir(dir: string): string[] | null, exists(file: string): boolean,
 *   envNames: string[], scripts: string[] }} repo paths are relative to the repository root, with `/`
 * @param {{ name: string, reason: string }[]} [pending] the scripts allowed to be undocumented (PENDING_D3)
 * @returns {{ errors: { file: string, message: string }[], info: string[] }}
 */
export function checkDocs(repo, pending = PENDING_D3) {
  const errors = [];
  const info = [];
  checkStructure(repo, errors);
  checkEnvTable(repo, errors);
  checkScripts(repo, pending, errors, info);
  checkLinks(repo, errors);
  checkReadme(repo, errors);
  return { errors, info };
}

/** The reader for a repository on the disk. Throws an Error with a message when the root or a file the check needs is unusable. */
export function fsRepo(root) {
  const abs = (rel) => path.join(root, ...rel.split("/"));
  const missing = (e) => e && (e.code === "ENOENT" || e.code === "ENOTDIR" || e.code === "EISDIR");
  const read = (rel) => {
    try {
      return fs.readFileSync(abs(rel), "utf8");
    } catch (e) {
      if (missing(e)) return null;
      throw new Error(`cannot read ${rel}: ${e.message}`);
    }
  };
  const readdir = (rel) => {
    try {
      return fs.readdirSync(abs(rel));
    } catch (e) {
      if (missing(e)) return null;
      throw new Error(`cannot read the folder ${rel}: ${e.message}`);
    }
  };
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new Error(`no repository root at ${root}`);
  const pkgText = read("package.json");
  if (pkgText === null) throw new Error(`no package.json in ${root}: is this the repository root?`);
  let scripts;
  try {
    scripts = Object.keys(JSON.parse(pkgText).scripts ?? {});
  } catch (e) {
    throw new Error(`package.json is not valid JSON: ${e.message}`);
  }
  const envSource = read(ENV_FILE);
  if (envSource === null) throw new Error(`no ${ENV_FILE} in ${root}: is this the repository root?`);
  return { read, readdir, exists: (rel) => fs.existsSync(abs(rel)), envNames: extractEnvNames(envSource), scripts };
}

/**
 * The command: an optional repository root in argv (default: the folder above scripts/), the reader from `makeRepo(root)`
 * (fsRepo in the real run, a stub in a test), the output through `log`, the list of the scripts allowed to be undocumented
 * (PENDING_D3; a test hands over its own). Returns the exit code.
 */
export function main(argv, defaultRoot, makeRepo, log, pending = PENDING_D3) {
  if (argv.length > 1) {
    log.error("usage: node scripts/docs-check.mjs [repository root]");
    return 2;
  }
  let repo;
  try {
    repo = makeRepo(argv[0] ?? defaultRoot);
  } catch (e) {
    log.error("docs check: " + e.message);
    return 2;
  }
  const { errors, info } = checkDocs(repo, pending);
  for (const line of info) log.log("docs check: " + line);
  for (const e of errors) log.error(`${e.file}: ${e.message}`);
  if (errors.length > 0) {
    log.error(`docs check: ${errors.length} problem(s)`);
    return 1;
  }
  log.log("docs check: ok");
  return 0;
}

// Only when node runs this file, not when a test imports it.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main(process.argv.slice(2), path.resolve(import.meta.dirname, ".."), fsRepo, console));
}
