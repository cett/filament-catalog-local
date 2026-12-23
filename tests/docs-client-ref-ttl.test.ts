import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CLIENT_REF_MAX, CLIENT_REF_TTL_HOURS } from "@/server/api-tokens/client-refs";
import { IDEMPOTENCY_KEY_HEADER } from "@/server/rest/endpoint";

// The operations chapter and the changelog say how long a stored answer of a `client_ref` lives, and how long the reference of the
// `Idempotency-Key` header may be. Both numbers are in the code (CLIENT_REF_TTL_HOURS, CLIENT_REF_MAX): this test reads them from the
// text and compares, so a change of the constant that leaves the text behind (or the other way round) fails here, in both languages.

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (...p: string[]) => fs.readFileSync(path.join(ROOT, ...p), "utf8");

/** The bullet of the REST section that starts with the bold title prefix, from the title to the end of its line. */
const bulletStartingWith = (lang: "en" | "hu", prefix: string) => {
  // the LAST match: "Repeating a write safely." is a bullet of the MCP section and again of the REST section, and this is the REST one
  const line = read("docs", lang, "3-operations.md")
    .split("\n")
    .filter((l) => l.startsWith(`- **${prefix}`))
    .at(-1);
  if (!line) throw new Error(`docs/${lang}/3-operations.md has no bullet that starts with "${prefix}"`);
  return line;
};

describe("the stored answer lives as long as the constant says", () => {
  it("the constant is the 24 hours the texts were written for", () => {
    expect(CLIENT_REF_TTL_HOURS).toBe(24);
  });

  for (const [lang, prefix, hours] of [
    ["en", "A repeat after ", /kept for (\d+) hours/],
    ["hu", "Ismétlés ", /(\d+) óráig/],
  ] as const) {
    it(`the ${lang} chapter says ${CLIENT_REF_TTL_HOURS} hours, in the title of the bullet and in its text`, () => {
      const bullet = bulletStartingWith(lang, prefix);
      expect(bullet).toContain(`${CLIENT_REF_TTL_HOURS} ${lang === "en" ? "hours" : "óra"}`);
      expect(Number(hours.exec(bullet)?.[1])).toBe(CLIENT_REF_TTL_HOURS);
      // the title carries the number too: nothing in the bullet may name another one
      const numbers = [...bullet.matchAll(/\b(\d+)\s+(?:hours|óra)/g)].map((m) => Number(m[1]));
      expect(new Set(numbers)).toEqual(new Set([CLIENT_REF_TTL_HOURS]));
    });
  }

  it("the changelog line of the expiry says the same number in English and in Hungarian", () => {
    const lines = read("CHANGELOG.md").split("\n");
    const en = lines.find((l) => l.startsWith("- A write that carries a `client_ref` is answered from the store for "));
    const hu = lines.find((l) => l.startsWith("  HU: A `client_ref`-fel küldött írás a tárolt választ adja vissza"));
    expect(en, "the English line").toBeDefined();
    expect(hu, "the Hungarian line").toBeDefined();
    expect(Number(/for (\d+) hours/.exec(en!)?.[1])).toBe(CLIENT_REF_TTL_HOURS);
    expect(Number(/(\d+) órán át/.exec(hu!)?.[1])).toBe(CLIENT_REF_TTL_HOURS);
    // "older than N hours" in the second sentence of both
    expect(Number(/older than (\d+) hours/.exec(en!)?.[1])).toBe(CLIENT_REF_TTL_HOURS);
    expect(Number(/(\d+) óránál régebbi/.exec(hu!)?.[1])).toBe(CLIENT_REF_TTL_HOURS);
  });
});

describe("the Idempotency-Key is described as the code reads it", () => {
  for (const lang of ["en", "hu"] as const) {
    it(`the ${lang} chapter names the header and its longest value`, () => {
      const bullet = bulletStartingWith(lang, lang === "en" ? "Repeating a write safely." : "Írás biztonságos ismétlése.");
      expect(bullet).toContain(`\`${IDEMPOTENCY_KEY_HEADER}\``);
      expect(bullet).toMatch(new RegExp(`\\b1\\D{1,12}${CLIENT_REF_MAX}\\b`));
    });
  }

  it("the changelog and the chapter spell the header the way the code does", () => {
    expect(IDEMPOTENCY_KEY_HEADER).toBe("Idempotency-Key");
    expect(read("CHANGELOG.md")).toContain(`\`${IDEMPOTENCY_KEY_HEADER}\``);
  });
});
