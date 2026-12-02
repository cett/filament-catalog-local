import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { flattenTuttirial } from "@/data/tuttirial-i18n";
import { runScript, tempStore, useStore } from "./script-helpers";

// scripts/env.ts, scripts/tuttirial-dump.ts and scripts/i18n-check.ts, run as the commands in the test process. The scripts that
// read files of the project read them from the working directory, so a cell that needs a tree of its own gives the script a
// temporary one (process.cwd is replaced for the run only); the one cell that checks the real project uses the real directory.

let store: ReturnType<typeof tempStore>;
let restoreEnv: () => void;
beforeEach(() => {
  store = tempStore();
  restoreEnv = useStore(store);
});
afterEach(() => {
  restoreEnv();
  store.cleanup();
});

const write = (root: string, rel: string, content: string) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), content);
};
const json = (value: unknown) => JSON.stringify(value);

describe("scripts/env.ts: the .env file of the working directory", () => {
  const envScript = () => import("../scripts/env");
  const NAME = "FILAMENT_SCRIPT_TEST_VALUE";
  afterEach(() => {
    delete process.env[NAME];
  });

  it("loads the variables of a .env file", async () => {
    write(store.dir, ".env", `${NAME}=from-the-file\n`);
    const r = await runScript(envScript, [], { cwd: store.dir });
    expect(r.thrown).toBeUndefined();
    expect(process.env[NAME]).toBe("from-the-file");
  });

  it("does not replace a variable that is already set", async () => {
    process.env[NAME] = "from-the-shell";
    write(store.dir, ".env", `${NAME}=from-the-file\n`);
    await runScript(envScript, [], { cwd: store.dir });
    expect(process.env[NAME]).toBe("from-the-shell");
  });

  it("does nothing, and does not fail, when there is no .env file", async () => {
    const r = await runScript(envScript, [], { cwd: store.dir });
    expect(r.thrown).toBeUndefined();
    expect(r.exit).toBeUndefined();
    expect(process.env[NAME]).toBeUndefined();
  });

  it("reads the file of the working directory, not one in another directory", async () => {
    write(store.dir, "elsewhere/.env", `${NAME}=wrong\n`);
    await runScript(envScript, [], { cwd: store.dir });
    expect(process.env[NAME]).toBeUndefined();
  });
});

describe("scripts/tuttirial-dump.ts: the Hungarian source as flat JSON", () => {
  const dumpScript = () => import("../scripts/tuttirial-dump");

  it("prints every key of the Tuttirial as indented JSON, ending with a newline", async () => {
    write(store.dir, "src/data/tuttirial.en.json", json({}));
    const r = await runScript(dumpScript, [], { cwd: store.dir });
    expect(r.stdout.endsWith("}\n")).toBe(true);
    expect(JSON.parse(r.stdout)).toEqual(flattenTuttirial());
    expect(r.stdout).toBe(JSON.stringify(flattenTuttirial(), null, 2) + "\n");
  });

  it("prints all of it also when the English overlay has some of the keys, unless --missing is given", async () => {
    const [first] = Object.keys(flattenTuttirial());
    write(store.dir, "src/data/tuttirial.en.json", json({ [first!]: "translated" }));
    const r = await runScript(dumpScript, [], { cwd: store.dir });
    expect(Object.keys(JSON.parse(r.stdout))).toHaveLength(Object.keys(flattenTuttirial()).length);
  });

  it("--missing prints only the keys the English overlay does not have yet, with their Hungarian text", async () => {
    const flat = flattenTuttirial();
    const [first, second] = Object.keys(flat);
    write(store.dir, "src/data/tuttirial.en.json", json({ [first!]: "translated", [second!]: "translated" }));
    const r = await runScript(dumpScript, ["--missing"], { cwd: store.dir });
    const out = JSON.parse(r.stdout) as Record<string, string>;
    expect(Object.keys(out)).toHaveLength(Object.keys(flat).length - 2);
    expect(first! in out).toBe(false);
    expect(second! in out).toBe(false);
    expect(out[Object.keys(out)[0]!]).toBe(flat[Object.keys(out)[0]!]);
  });

  it("--missing counts a key with an empty translation as present: that is the gate's finding (\"empty value\"), not the dump's", async () => {
    const flat = flattenTuttirial();
    const [first] = Object.keys(flat);
    write(store.dir, "src/data/tuttirial.en.json", json({ [first!]: "" }));
    const r = await runScript(dumpScript, ["--missing"], { cwd: store.dir });
    const out = JSON.parse(r.stdout) as Record<string, string>;
    expect(first! in out).toBe(false);
    expect(Object.keys(out)).toHaveLength(Object.keys(flat).length - 1);
  });

  it("--missing prints an empty object when the overlay has every key", async () => {
    const all = Object.fromEntries(Object.keys(flattenTuttirial()).map((k) => [k, "x"]));
    write(store.dir, "src/data/tuttirial.en.json", json(all));
    const r = await runScript(dumpScript, ["--missing"], { cwd: store.dir });
    expect(r.stdout).toBe("{}\n");
  });

  it("a missing overlay file is an error of the script, not an empty answer", async () => {
    const r = await runScript(dumpScript, [], { cwd: store.dir });
    expect(String((r.thrown as { code?: string } | undefined)?.code)).toBe("ENOENT");
    expect(r.stdout).toBe("");
  });
});

describe("scripts/i18n-check.ts: the translation gate", () => {
  const checkScript = () => import("../scripts/i18n-check");
  const total = () => Object.keys(flattenTuttirial()).length;

  /** A project tree that passes: two keys in both languages, both used (one in src/, one in scripts/), an empty overlay. */
  function tree(
    over: { hu?: Record<string, string>; en?: Record<string, string>; src?: string; scripts?: string; exceptions?: unknown } = {},
  ) {
    write(store.dir, "src/i18n/hu.json", json(over.hu ?? { "a.one": "Egy", "a.two": "Kettő" }));
    write(store.dir, "src/i18n/en.json", json(over.en ?? { "a.one": "One", "a.two": "Two" }));
    write(store.dir, "src/i18n/check-exceptions.json", json(over.exceptions ?? {}));
    write(store.dir, "src/data/tuttirial.en.json", json({}));
    write(store.dir, "src/x.ts", over.src ?? 'export const a = t("a.one");\n');
    write(store.dir, "scripts/y.ts", over.scripts ?? 'export const b = t("a.two");\n');
  }
  const run = (args: string[] = []) => runScript(checkScript, args, { cwd: store.dir });

  it("a project that is in order: no exit call, the counts, and the all-clear line", async () => {
    tree();
    const r = await run();
    expect(r.exit).toBeUndefined();
    expect(r.error).toEqual([]);
    expect(r.log).toEqual([`\ni18n: 2 kulcs (hu) / 2 (en) · Tuttirial overlay: 0/${total()} szöveg lefordítva`, "✓ i18n rendben."]);
  });

  it("the real project passes the gate (the same check CI runs)", async () => {
    const r = await runScript(checkScript, []);
    expect(r.error).toEqual([]);
    expect(r.exit).toBeUndefined();
    expect(r.log.at(-1)).toBe("✓ i18n rendben.");
  });

  it("a key in one language only: exit 1 with the rule, the key and the count", async () => {
    tree({ en: { "a.one": "One" } });
    const r = await run();
    expect(r.exit).toBe(1);
    expect(r.error.join("\n")).toContain("✗ Kulcs-paritás (hu.json ↔ en.json) \u2013 1 db");
    expect(r.error.join("\n")).toContain("a.two");
    expect(r.error.at(-1)).toBe("\n1 hiba.");
    expect(r.log).toEqual([`\ni18n: 2 kulcs (hu) / 1 (en) · Tuttirial overlay: 0/${total()} szöveg lefordítva`]); // the counts, and no "rendben"
  });

  it("a placeholder that differs between the languages is an error", async () => {
    tree({ hu: { "a.one": "Szia {name}", "a.two": "Kettő" }, en: { "a.one": "Hi", "a.two": "Two" } });
    const r = await run();
    expect(r.exit).toBe(1);
    expect(r.error.join("\n")).toContain("✗ Eltérő {helyőrzők} \u2013 1 db");
  });

  it("a key the code uses but the dictionary does not have, and a key nothing uses, are errors", async () => {
    tree({ src: 'export const a = t("a.one"); export const z = t("a.nowhere");\n', scripts: "export const none = 1;\n" });
    const r = await run();
    expect(r.exit).toBe(1);
    const err = r.error.join("\n");
    expect(err).toContain("✗ A kódban használt, de hiányzó kulcsok \u2013 1 db");
    expect(err).toContain("a.nowhere");
    expect(err).toContain("✗ Nem használt kulcsok \u2013 1 db"); // a.two: only scripts/y.ts used it, and it no longer does
    expect(err).toContain("a.two");
  });

  it("the exceptions file lets a deliberate number difference, an unused key and a key-like literal through, and only then", async () => {
    const files = {
      hu: { "a.one": "Egy 2", "a.two": "Kettő" },
      en: { "a.one": "One 3", "a.two": "Two" },
      src: 'export const a = t("a.one"); export const file = "a.notakey";\n',
      scripts: "export const none = 1;\n",
    };
    tree({ ...files, exceptions: {} });
    const strict = await run();
    expect(strict.exit).toBe(1);
    const err = strict.error.join("\n");
    expect(err).toContain("✗ Eltérő számok (kivétel: src/i18n/check-exceptions.json) \u2013 1 db");
    expect(err).toContain("✗ A kódban használt, de hiányzó kulcsok \u2013 1 db");
    expect(err).toContain("✗ Nem használt kulcsok \u2013 1 db");
    tree({ ...files, exceptions: { numbers: ["a.one"], unused: ["a.two"], notKeys: ["a.notakey"] } });
    const allowed = await run();
    expect(allowed.exit).toBeUndefined();
    expect(allowed.error).toEqual([]);
    expect(allowed.log.at(-1)).toBe("✓ i18n rendben.");
  });

  it("checks the Tuttirial overlay against the source: a changed number is an error named after the overlay, unless the exceptions list it", async () => {
    const flat = flattenTuttirial();
    const key = Object.keys(flat).find((k) => /\d/.test(flat[k]!))!;
    tree();
    write(store.dir, "src/data/tuttirial.en.json", json({ [key]: `${flat[key]} 99` }));
    const r = await run();
    expect(r.exit).toBe(1);
    expect(r.error.join("\n")).toContain("✗ Eltérő számok (kivétel: src/i18n/check-exceptions.json) \u2013 1 db");
    expect(r.error.join("\n")).toContain(`tuttirial.en.json › ${key}`);
    expect(r.log).toEqual([`\ni18n: 2 kulcs (hu) / 2 (en) · Tuttirial overlay: 1/${total()} szöveg lefordítva`]);
    write(store.dir, "src/i18n/check-exceptions.json", json({ tuttirialNumbers: [key] }));
    const allowed = await run();
    expect(allowed.exit).toBeUndefined();
    expect(allowed.log.at(-1)).toBe("✓ i18n rendben.");
  });

  it("looks into scripts/ and into nested directories of src/ for the keys in use, and only at .ts and .tsx files", async () => {
    tree({ src: "export const none = 1;\n", scripts: 'export const b = t("a.two");\n' });
    write(store.dir, "src/deep/er/z.tsx", 'export const c = <p>{t("a.one")}</p>;\n');
    write(store.dir, "src/notes.md", 't("a.ignored")\n');
    const r = await run();
    expect(r.error).toEqual([]);
    expect(r.log.at(-1)).toBe("✓ i18n rendben.");
  });

  it("--full also makes a missing Tuttirial translation an error, and says so in the summary", async () => {
    tree();
    const lenient = await run();
    expect(lenient.exit).toBeUndefined();
    const strict = await run(["--full"]);
    expect(strict.exit).toBe(1);
    expect(strict.error.join("\n")).toContain("✗ Tuttirial angol overlay");
    expect(strict.error.at(-1)).toMatch(/^\n\d+ hiba\.$/);
    expect(strict.log).toEqual([`\ni18n: 2 kulcs (hu) / 2 (en) · Tuttirial overlay: 0/${total()} szöveg lefordítva (--full)`]);
  });
});

describe("tests/script-helpers.ts: a script never runs against a real store", () => {
  const nothing = () => Promise.resolve();

  it("runs when the database and the upload directory are in the temp directory", async () => {
    const r = await runScript(nothing);
    expect(r.thrown).toBeUndefined();
  });

  it("refuses a database outside the temp directory, and does not load the script", async () => {
    process.env.DATABASE_URL = "file:./outside-the-temp-directory.db";
    let loaded = false;
    await expect(
      runScript(async () => {
        loaded = true;
      }),
    ).rejects.toThrow(/database outside the temp directory/);
    expect(loaded).toBe(false);
  });

  it("refuses an upload directory outside the temp directory, whatever the database is", async () => {
    process.env.UPLOAD_DIR = "./outside-the-temp-directory-uploads";
    let loaded = false;
    await expect(
      runScript(async () => {
        loaded = true;
      }),
    ).rejects.toThrow(/upload directory outside the temp directory/);
    expect(loaded).toBe(false);
  });

  it("a sibling directory that only starts with the temp path is not inside it", async () => {
    process.env.UPLOAD_DIR = `${fs.realpathSync(os.tmpdir())}-sibling${path.sep}uploads`;
    await expect(runScript(nothing)).rejects.toThrow(/upload directory outside the temp directory/);
  });
});
