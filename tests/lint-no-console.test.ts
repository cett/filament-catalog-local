import path from "node:path";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

// `no-console` for src, with one exception: the logging helper src/lib/log.ts. Like tests/lint-rules.test.ts, these cells run the real
// configuration on small source texts, so a rule that is loosened, mis-scoped or removed turns a cell red.

const ROOT = path.resolve(__dirname, "..");
const eslint = new ESLint({ cwd: ROOT });

/** The rule ids ESLint reports as errors for `code` as if it were the file `file` (relative to the project root). */
async function rulesFor(file: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath: path.join(ROOT, file) });
  return result.messages.filter((m) => m.severity === 2).map((m) => m.ruleId ?? "parse-error");
}

describe("no console in src", () => {
  it.each(["log", "warn", "error", "info", "debug", "trace"])(
    "flags console.%s in a server module, a page, a component, a lib and the i18n core",
    async (method) => {
      const code = `export const x = () => console.${method}("a");\n`;
      for (const file of [
        "src/server/x.ts",
        "src/app/page.tsx",
        "src/components/x.tsx",
        "src/lib/x.ts",
        "src/i18n/x.ts",
        "src/app/api/x/route.ts",
      ]) {
        expect(await rulesFor(file, code), `${file} console.${method}`).toContain("no-console");
      }
    },
  );

  it("flags the bracket spelling and a call inside a nested function too", async () => {
    expect(await rulesFor("src/server/x.ts", 'export const x = () => console["log"]("a");\n')).toContain("no-console");
    expect(await rulesFor("src/server/x.ts", 'export function f() { return [1].map(() => { console.warn("a"); }); }\n')).toContain(
      "no-console",
    );
  });

  it("allows it in the logging helper and nowhere near it", async () => {
    const code = 'export const x = () => console.warn("a");\n';
    expect(await rulesFor("src/lib/log.ts", code)).not.toContain("no-console");
    // a neighbour of the helper is not the helper
    expect(await rulesFor("src/lib/log2.ts", code)).toContain("no-console");
    expect(await rulesFor("src/lib/log/x.ts", code)).toContain("no-console");
  });

  it("does not reach outside src: tests, scripts and the config files may use the console", async () => {
    const code = 'export const x = () => console.log("a");\n';
    for (const file of ["tests/x.test.ts", "scripts/x.ts", "scripts/win/x.cjs", "next.config.ts", "playwright.config.ts"]) {
      expect(await rulesFor(file, code), file).not.toContain("no-console");
    }
  });

  it("does not flag code that merely has the word console in it", async () => {
    expect(
      await rulesFor("src/server/x.ts", 'export const x = { console: 1 }.console;\nexport const s = "console.log(1)"; // console.log\n'),
    ).not.toContain("no-console");
  });

  it("is an error, not a warning", async () => {
    const [result] = await eslint.lintText('export const x = () => console.log("a");\n', { filePath: path.join(ROOT, "src/server/x.ts") });
    const hit = result.messages.find((m) => m.ruleId === "no-console");
    expect(hit?.severity).toBe(2);
  });
});

describe("the other architecture rules still fire next to it", () => {
  it("flags the environment read, the redirect import and a hand-built select in the same file as a console call", async () => {
    expect(await rulesFor("src/server/x.ts", 'export const a = process.env.X;\nconsole.log("a");\n')).toEqual(
      expect.arrayContaining(["no-restricted-properties", "no-console"]),
    );
    expect(
      await rulesFor("src/server/x.ts", 'import { redirect } from "next/navigation";\nexport const a = redirect;\nconsole.log("a");\n'),
    ).toEqual(expect.arrayContaining(["no-restricted-imports", "no-console"]));
    expect(await rulesFor("src/components/x.tsx", 'export const C = () => { console.log("a"); return <select />; };\n')).toEqual(
      expect.arrayContaining(["no-restricted-syntax", "no-console"]),
    );
  });

  it("flags the database import in a component next to a console call", async () => {
    expect(
      await rulesFor(
        "src/components/x.tsx",
        'import { getDb } from "@/db/client";\nexport const C = () => { console.log(getDb); return null; };\n',
      ),
    ).toEqual(expect.arrayContaining(["no-restricted-imports", "no-console"]));
  });
});
