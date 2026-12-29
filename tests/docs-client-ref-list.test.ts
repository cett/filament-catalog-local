import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { exposedTools } from "@/server/mcp/protocol";

// The operations chapter says which write tools take a `client_ref`. That list is the exposed writers with `clientRef: true`, no more
// and no fewer: a writer that gains or loses the reference, or a new exposed writer, makes this test say that the chapter (both
// languages) needs the change too. The text only says what the code does; this test is what keeps the two together.

const ROOT = path.resolve(import.meta.dirname, "..");

/** The bullet of the chapter about repeating a write, from its bold title to the end of its line. */
const bulletOf = (lang: "en" | "hu", title: string) => {
  const line = fs
    .readFileSync(path.join(ROOT, "docs", lang, "3-operations.md"), "utf8")
    .split("\n")
    .find((l) => l.startsWith(`- **${title}**`));
  if (!line) throw new Error(`docs/${lang}/3-operations.md has no bullet "${title}"`);
  return line.slice(`- **${title}**`.length).trim();
};

const names = (text: string) => [...text.matchAll(/`([a-z][a-z_]*)`/g)].map((m) => m[1]!);

const writers = () => exposedTools().filter((c) => c.kind !== "read");
const withRef = () =>
  writers()
    .filter((c) => c.clientRef === true)
    .map((c) => c.name)
    .sort();

describe("the operations chapter lists the write tools that take a client_ref", () => {
  it("the code side is what the chapter was written for: fourteen writers take one", () => {
    expect(withRef()).toEqual(
      [
        "location_save",
        "equipment_dryer_add",
        "print_add",
        "profile_create",
        "profile_create_from_catalog",
        "profile_note_add",
        "profile_print_profile_add",
        "profile_source_add",
        "purchase_create",
        "spool_add",
        "spool_dry_batch",
        "spool_event_add",
        "spool_move",
        "location_bag_create",
      ].sort(),
    );
  });

  for (const [lang, title] of [
    ["en", "Repeating a write safely."],
    ["hu", "Írás biztonságos ismétlése."],
  ] as const) {
    describe(lang, () => {
      const bullet = bulletOf(lang, title);
      // the first sentence names the tools that take the reference
      const first = bullet.split(/\.\s/)[0]!;

      it("its first sentence names exactly the exposed writers with clientRef: true", () => {
        const exposed = new Set(writers().map((c) => c.name));
        expect(
          names(first)
            .filter((n) => exposed.has(n))
            .sort(),
        ).toEqual(withRef());
      });

      it("every other exposed writer is named in the bullet too, so a new writer needs a decision here", () => {
        const mentioned = new Set(names(bullet));
        for (const c of writers()) expect(mentioned.has(c.name), `${lang}: ${c.name}`).toBe(true);
      });
    });
  }
});
