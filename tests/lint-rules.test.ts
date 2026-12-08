import fs from "node:fs";
import path from "node:path";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

// The architecture rules live in eslint.config.mjs. These tests run the real configuration on small source texts, so a
// rule that is loosened, mis-scoped or removed turns a test red instead of silently allowing the pattern again.

const ROOT = path.resolve(__dirname, "..");
const eslint = new ESLint({ cwd: ROOT });

/** The rule ids ESLint reports for `code` as if it were the file `file` (relative to the project root). */
async function rulesFor(file: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: path.join(ROOT, file) });
  // only errors count: a rule that is turned down to a warning no longer fails `npm run lint`
  return result.messages.filter((m) => m.severity === 2).map((m) => m.ruleId ?? "parse-error");
}

describe("the environment is read only in src/config/env.ts", () => {
  const read = 'export const x = process.env.SOME_VARIABLE ?? "a";\n';

  it("flags process.env in a server module, a page, a component and a route", async () => {
    for (const file of ["src/server/x.ts", "src/app/page.tsx", "src/components/x.tsx", "src/app/api/x/route.ts", "src/db/x.ts"]) {
      expect(await rulesFor(file, read), file).toContain("no-restricted-properties");
    }
  });

  it("flags the other spellings of the same access too", async () => {
    for (const code of [
      'export const x = process["env"].A;\n',
      "export const x = { ...process.env };\n",
      "const { A } = process.env;\nexport { A };\n",
    ]) {
      expect(await rulesFor("src/server/x.ts", code), code).toContain("no-restricted-properties");
    }
  });

  it("allows it in the config module itself", async () => {
    expect(await rulesFor("src/config/env.ts", read)).not.toContain("no-restricted-properties");
  });

  it("does not reach outside src: tests, scripts and the Next config keep reading the environment themselves", async () => {
    for (const file of ["tests/x.test.ts", "scripts/x.ts", "next.config.ts", "playwright.config.ts"]) {
      expect(await rulesFor(file, read), file).not.toContain("no-restricted-properties");
    }
  });

  it("does not flag code that does not touch the environment", async () => {
    expect(await rulesFor("src/server/x.ts", "export const x = process.cwd();\n")).not.toContain("no-restricted-properties");
  });
});

describe("pages, components and routes do not import the database layer", () => {
  const imports = [
    'import { getDb } from "@/db/client";\nexport const x = getDb;\n',
    'import { schema } from "@/db/client";\nexport const x = schema;\n',
    'import * as schema from "@/db/schema";\nexport const x = schema;\n',
    'import { eq } from "drizzle-orm";\nexport const x = eq;\n',
    'import { drizzle } from "drizzle-orm/better-sqlite3";\nexport const x = drizzle;\n',
    'import Database from "better-sqlite3";\nexport const x = Database;\n',
    'import type { DB } from "@/db/client";\nexport type X = DB;\n',
    'import { getDb } from "../../db/client";\nexport const x = getDb;\n',
    'import { other } from "@/db/other";\nexport const x = other;\n',
    'import { other } from "../db/other";\nexport const x = other;\n',
  ];

  it("flags every way of importing it in a page, a component, a route and a server action file", async () => {
    for (const file of ["src/app/x/page.tsx", "src/app/api/x/route.ts", "src/app/actions.ts", "src/components/x.tsx"]) {
      for (const code of imports) expect(await rulesFor(file, code), `${file}: ${code}`).toContain("no-restricted-imports");
    }
  });

  it("allows the server modules, the database layer itself, the scripts and the tests to import it", async () => {
    for (const file of ["src/server/x.ts", "src/db/x.ts", "scripts/x.ts", "tests/x.test.ts"]) {
      for (const code of imports) expect(await rulesFor(file, code), `${file}: ${code}`).not.toContain("no-restricted-imports");
    }
  });

  it("does not flag the imports a page legitimately has", async () => {
    const ok = 'import { loadCatalog } from "@/server/catalog";\nimport { z } from "zod";\nexport const x = [loadCatalog, z];\n';
    for (const file of ["src/app/x/page.tsx", "src/components/x.tsx"]) {
      expect(await rulesFor(file, ok), file).not.toContain("no-restricted-imports");
    }
  });
});

describe("the flash redirect is built in src/server/action.ts only", () => {
  /** The error messages of the rule `no-restricted-imports` for `code` as if it were `file`. */
  async function restricted(file: string, code: string): Promise<string[]> {
    const [result] = await eslint.lintText(code, { filePath: path.join(ROOT, file) });
    return result.messages.filter((m) => m.severity === 2 && m.ruleId === "no-restricted-imports").map((m) => m.message);
  }

  const redirects = [
    'import { redirect } from "next/navigation";\nexport const x = redirect;\n',
    'import { notFound, redirect } from "next/navigation";\nexport const x = [notFound, redirect];\n',
    'import { redirect as go } from "next/navigation";\nexport const x = go;\n',
    'import * as nav from "next/navigation";\nexport const x = nav;\n',
  ];
  const REDIRECT_RULE = /back\(\) \/ guard\(\)/;

  it("flags importing redirect in an action file, a page, a component, a server module, the i18n and lib folders", async () => {
    const files = [
      "src/app/actions.ts",
      "src/app/equipment-actions.ts",
      "src/app/x/page.tsx",
      "src/components/x.tsx",
      "src/server/x.ts",
      "src/server/actions.ts",
      "src/i18n/actions.ts",
      "src/lib/x.ts",
      "src/db/x.ts",
    ];
    for (const file of files) {
      for (const code of redirects) {
        const found = await restricted(file, code);
        expect(found.length, `${file}: ${code}`).toBeGreaterThan(0);
        expect(found.join("\n"), `${file}: ${code}`).toMatch(REDIRECT_RULE);
      }
    }
  });

  it("allows it in src/server/action.ts and nowhere else it is named", async () => {
    for (const code of redirects) expect(await restricted("src/server/action.ts", code), code).toStrictEqual([]);
    // a file that only looks like it: same folder, other names
    for (const file of ["src/server/action2.ts", "src/server/actions.ts", "src/app/action.ts", "src/components/action.ts"]) {
      expect((await restricted(file, redirects[0])).length, file).toBeGreaterThan(0);
    }
  });

  it("keeps notFound and the client router hooks allowed, in pages and in components", async () => {
    const ok = [
      'import { notFound } from "next/navigation";\nexport const x = notFound;\n',
      'import { useRouter, usePathname, useSearchParams } from "next/navigation";\nexport const x = [useRouter, usePathname, useSearchParams];\n',
      'import { revalidatePath } from "next/cache";\nexport const x = revalidatePath;\n',
    ];
    for (const file of ["src/app/x/page.tsx", "src/components/x.tsx", "src/app/actions.ts", "src/server/x.ts"]) {
      for (const code of ok) expect(await restricted(file, code), `${file}: ${code}`).toStrictEqual([]);
    }
  });

  it("does not reach outside src: tests, scripts and the root configs may import redirect", async () => {
    for (const file of ["tests/x.test.ts", "scripts/x.ts", "next.config.ts", "e2e/x.spec.ts"]) {
      expect(await restricted(file, redirects[0]), file).toStrictEqual([]);
    }
  });

  it("src/app and src/components still get BOTH rules: the later block must not replace the redirect entry or the db patterns", async () => {
    const both = 'import { redirect } from "next/navigation";\nimport { getDb } from "@/db/client";\nexport const x = [redirect, getDb];\n';
    for (const file of ["src/app/actions.ts", "src/app/x/page.tsx", "src/components/x.tsx"]) {
      const found = await restricted(file, both);
      expect(found, file).toHaveLength(2);
      expect(
        found.filter((m) => REDIRECT_RULE.test(m)),
        file,
      ).toHaveLength(1);
      expect(
        found.filter((m) => /database layer/.test(m)),
        file,
      ).toHaveLength(1);
    }
    // outside src/app and src/components only the redirect entry applies
    expect(await restricted("src/server/x.ts", both)).toHaveLength(1);
  });
});

describe("forms and tables are built from the templates (Field, Select, DataTable)", () => {
  /** The messages of `no-restricted-syntax` (errors only) for `code` as if it were `file`. */
  async function hand(file: string, code: string): Promise<string[]> {
    const [result] = await eslint.lintText(code, { filePath: path.join(ROOT, file) });
    return result.messages.filter((m) => m.severity === 2 && m.ruleId === "no-restricted-syntax").map((m) => m.message);
  }
  const SELECT = /Select template/;
  const TABLE = /DataTable template/;
  const INPUT = /direct child of a Field/;
  const PROBE = "src/components/x.tsx";
  const jsx = (body: string) => `export const x = (\n  ${body}\n);\n`;

  it("flags a hand-built select, table, input and textarea, each with its own message", async () => {
    expect(await hand(PROBE, jsx("<select name='a' />"))).toEqual([expect.stringMatching(SELECT)]);
    expect(await hand(PROBE, jsx("<table><tbody /></table>"))).toEqual([expect.stringMatching(TABLE)]);
    expect(await hand(PROBE, jsx("<input name='a' />"))).toEqual([expect.stringMatching(INPUT)]);
    expect(await hand(PROBE, jsx("<textarea name='a' />"))).toEqual([expect.stringMatching(INPUT)]);
    // the text-like types are all flagged: a missing type, a search box, a date, a number, a dynamic type
    for (const type of [
      "",
      " type='text'",
      " type='search'",
      " type='date'",
      " type='number'",
      " type='color'",
      " type='url'",
      " type={t}",
    ]) {
      expect(await hand(PROBE, jsx(`<input name='a'${type} />`)), type).toHaveLength(1);
    }
  });

  it("flags every element of a form, not only the first", async () => {
    const found = await hand(PROBE, jsx("<form><select /><input /><textarea /><table /></form>"));
    expect(found).toHaveLength(4);
  });

  it("lets the controls that carry no text label pass, by their type", async () => {
    for (const type of ["hidden", "checkbox", "radio", "file", "submit", "button"]) {
      expect(await hand(PROBE, jsx(`<input type='${type}' name='a' />`)), type).toStrictEqual([]);
    }
    // an exempt type is an exact word: a longer value is a text-like type again
    expect(await hand(PROBE, jsx("<input type='checkboxes' />"))).toHaveLength(1);
    expect(await hand(PROBE, jsx("<input type='hiddenx' />"))).toHaveLength(1);
    expect(await hand(PROBE, jsx("<input type='xfile' />"))).toHaveLength(1);
  });

  it("lets an input pass as the direct child of a Field, also through one expression", async () => {
    const direct = "<Field label='a'><input name='a' /></Field>";
    const area = "<Field label='a'><textarea name='a' /></Field>";
    const plain = "<Field label='a'>{<input name='a' />}</Field>";
    const cond = "<Field label='a'>{ok ? <input name='a' /> : <input name='b' />}</Field>";
    const logical = "<Field label='a'>{ok && <input name='a' />}</Field>";
    for (const body of [direct, area, plain, cond, logical]) expect(await hand(PROBE, jsx(body)), body).toStrictEqual([]);
  });

  it("flags an input that is only somewhere inside a Field: in a div, a fragment, a map, a second expression level", async () => {
    for (const body of [
      "<Field label='a'><div><input name='a' /></div></Field>",
      "<Field label='a'><><input name='a' /></></Field>",
      "<Field label='a'>{list.map((i) => <input key={i} name='a' />)}</Field>",
      "<Field label='a'>{ok ? (n ? <input name='a' /> : null) : null}</Field>",
      "<Other label='a'><input name='a' /></Other>",
      "<div><Field label='a'><input name='a' /></Field><input name='b' /></div>",
    ]) {
      expect(await hand(PROBE, jsx(body)), body).toHaveLength(1);
    }
    // a Field does not cure a select or a table: those go through their templates
    expect(await hand(PROBE, jsx("<Field label='a'><select name='a' /></Field>"))).toHaveLength(1);
    expect(await hand(PROBE, jsx("<Field label='a'><table /></Field>"))).toHaveLength(1);
  });

  it("does not flag a component that is only named like the element: Select, DataTable, Input", async () => {
    expect(await hand(PROBE, jsx("<Select name='a' />"))).toStrictEqual([]);
    expect(await hand(PROBE, jsx("<DataTable rows={[]} />"))).toStrictEqual([]);
    expect(await hand(PROBE, jsx("<Input name='a' />"))).toStrictEqual([]);
  });

  it("reaches src/app and src/components, and nothing else", async () => {
    const code = jsx("<div><select /><input /><table /></div>");
    for (const file of ["src/app/x/page.tsx", "src/app/x.tsx", "src/components/x.tsx", "src/components/deep/er/x.tsx"]) {
      expect(await hand(file, code), file).toHaveLength(3);
    }
    for (const file of ["src/server/x.tsx", "src/lib/x.tsx", "src/i18n/x.tsx", "tests/x.test.tsx", "scripts/x.tsx", "e2e/x.tsx"]) {
      expect(await hand(file, code), file).toStrictEqual([]);
    }
  });

  it("leaves out the two template files that hold the raw elements, and only those", async () => {
    const code = jsx("<div><select /><input /><table /></div>");
    for (const file of ["src/components/select.tsx", "src/components/data-table.tsx"]) {
      expect(await hand(file, code), file).toStrictEqual([]);
    }
    // a file that only looks like a template: another folder or another name
    for (const file of [
      "src/app/select.tsx",
      "src/components/select2.tsx",
      "src/components/x/select.tsx",
      "src/components/field.tsx",
      "src/components/data-tables.tsx",
    ]) {
      expect(await hand(file, code), file).toHaveLength(3);
    }
  });

  it("is an error, not a warning, with the three selectors in ONE block", async () => {
    const config = await eslint.calculateConfigForFile(path.join(ROOT, PROBE));
    const entry = config.rules?.["no-restricted-syntax"];
    expect(entry?.[0]).toBe(2);
    expect(entry?.length).toBe(4);
  });

  it("src/app and src/components still get the other architecture rules in the same file: a later block must not replace this one", async () => {
    const code = [
      'import { redirect } from "next/navigation";',
      'import { getDb } from "@/db/client";',
      "export const a = [redirect, getDb, process.env.A];",
      "export const x = <select />;",
      "",
    ].join("\n");
    for (const file of ["src/app/x/page.tsx", "src/components/x.tsx"]) {
      const rules = await rulesFor(file, code);
      expect(
        rules.filter((r) => r === "no-restricted-imports"),
        file,
      ).toHaveLength(2);
      expect(rules, file).toContain("no-restricted-properties");
      expect(rules, file).toContain("no-restricted-syntax");
    }
  });

  // --- the allowlist: the files that still hold hand-built controls ---
  // The expected list is a literal, in the test, so a file can neither slip into the config nor stay in it unnoticed.
  // Each entry shrinks in the commit that adopts the templates in that file.
  const EXPECTED_ALLOWED = [
    "src/components/compare-view.tsx",
    "src/components/filament-page/documents.tsx",
    "src/components/filament-page/notes.tsx",
    "src/components/filament-page/sources.tsx",
    "src/components/filament-page/spool-event-fields.tsx",
    "src/components/nav.tsx",
    "src/components/profile-form.tsx",
    "src/components/purchase-form.tsx",
    "src/components/tuttirial/filter-panel.tsx",
  ];
  // The number of findings of the three selectors per allowed file (the count ratchet): a new hand-built control in an
  // allowed file raises its count and fails the test; an adopted site lowers it and the number is lowered here too.
  const EXPECTED_COUNT: Record<string, number> = {
    "src/components/compare-view.tsx": 2,
    "src/components/filament-page/documents.tsx": 1,
    "src/components/filament-page/notes.tsx": 2,
    "src/components/filament-page/sources.tsx": 6,
    "src/components/filament-page/spool-event-fields.tsx": 2,
    "src/components/nav.tsx": 2,
    "src/components/profile-form.tsx": 4,
    "src/components/purchase-form.tsx": 1,
    "src/components/tuttirial/filter-panel.tsx": 1,
  };
  const TEMPLATES = ["src/components/select.tsx", "src/components/data-table.tsx"];

  /** Every .tsx file under src/app and src/components, relative to the root. */
  function tsxFiles(): string[] {
    const out: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
        const rel = `${dir}/${entry.name}`;
        if (entry.isDirectory()) walk(rel);
        else if (entry.name.endsWith(".tsx")) out.push(rel);
      }
    };
    walk("src/app");
    walk("src/components");
    return out.sort();
  }

  it("the allowed files are EXACTLY the expected list (the files where a hand-built control is not flagged)", async () => {
    const probe = jsx("<div><select /><table /><input /></div>");
    const notFlagged: string[] = [];
    for (const file of tsxFiles()) if ((await hand(file, probe)).length === 0) notFlagged.push(file);
    expect(notFlagged).toStrictEqual([...EXPECTED_ALLOWED, ...TEMPLATES].sort());
  });

  it("the expected lists are consistent: the same files, sorted, every one on disk", () => {
    expect(Object.keys(EXPECTED_COUNT).sort()).toStrictEqual([...EXPECTED_ALLOWED].sort());
    expect([...EXPECTED_ALLOWED]).toStrictEqual([...EXPECTED_ALLOWED].sort());
    for (const file of [...EXPECTED_ALLOWED, ...TEMPLATES]) expect(fs.existsSync(path.join(ROOT, file)), file).toBe(true);
    // no file with a zero or a negative count stays in the list
    for (const [file, n] of Object.entries(EXPECTED_COUNT)) expect(n, file).toBeGreaterThan(0);
  });

  it("the end state: 9 files with 21 documented stays, and the config gives each one reason line that starts with `stays:`", () => {
    const source = fs.readFileSync(path.join(ROOT, "eslint.config.mjs"), "utf8");
    const block = /const HAND_BUILT_ALLOWED = \{\n([\s\S]*?)\n\};/.exec(source)?.[1] ?? "";
    const entry = /^ {2}"([^"]+)":\s+"([^"]+)",$/gm;
    const entries = [...block.matchAll(entry)];
    expect(entries.map((m) => m[1]).sort()).toStrictEqual([...EXPECTED_ALLOWED].sort());
    // nothing else sits in the block: no extra key, no dropped or continued line
    expect(block.replace(entry, "").trim()).toBe("");
    for (const m of entries) expect(m[2], m[1]).toMatch(/^stays: \S.{9,}/);
    expect(EXPECTED_ALLOWED).toHaveLength(9);
    expect(Object.values(EXPECTED_COUNT).reduce((a, b) => a + b, 0)).toBe(21);
  });

  it("every allowed file holds exactly the expected number of hand-built controls (the count ratchet, selectors forced on)", async () => {
    for (const file of EXPECTED_ALLOWED) {
      // the real source text, linted as a file that is in scope and NOT allowed: the selectors are the config's own
      const source = fs.readFileSync(path.join(ROOT, file), "utf8");
      expect((await hand("src/components/zz-count-probe.tsx", source)).length, file).toBe(EXPECTED_COUNT[file]);
    }
  });
});
