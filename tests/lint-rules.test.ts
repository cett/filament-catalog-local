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
