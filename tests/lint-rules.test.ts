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
