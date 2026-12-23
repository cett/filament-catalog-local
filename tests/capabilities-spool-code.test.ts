import { beforeAll, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { tFor } from "@/i18n/core";
import { translateError } from "@/i18n/errors";
import { execute, getCapability, type CapabilityContext } from "@/server/capabilities";
import { setSetting } from "@/server/settings";
import { spoolIdByCode } from "@/server/stock";
import { newSpool } from "./capabilities-helpers";

// An unknown spool code is refused with codes that exist, so an agent can correct its call: the sealed and open ones, at most 20 of
// them, and the number of the rest.

beforeAll(() => setSetting("language", "en"));

const ctx: CapabilityContext = { source: "rest", actor: "agent-a" };
const refusalOf = async (name: string, input: unknown) => {
  const r = await execute(getCapability(name)!, input, ctx);
  expect(r.ok).toBe(false);
  return (r as { ok: false; error: { code: string; message: string; details?: unknown } }).error;
};
const messageOf = async (code: string) => (await refusalOf("spool_get", { spool_code: code })).message;

/** Takes every spool made so far off the list, so each case counts only its own. */
const emptyTheShelf = () => getDb().update(schema.spools).set({ status: "discarded" }).run();
const codesOf = (n: number) => Array.from({ length: n }, () => newSpool().code);

describe("an unknown spool code", () => {
  it("with no sealed or open spool the answer says so", async () => {
    expect(await messageOf("FC-9999")).toBe("Spool not found: FC-9999. There is no sealed or open spool, see spool_list");
  });

  it("a read and a write name the code that was sent and the codes that exist, in the order of the codes", async () => {
    emptyTheShelf();
    const [a, b] = codesOf(2);
    const message = `Spool not found: FC-9999. Sealed and open spools: ${a}, ${b}`;
    for (const [name, input] of [
      ["spool_get", { spool_code: "FC-9999" }],
      ["spool_event_add", { spool_code: "FC-9999", type: "note", note: "x" }],
      ["spool_dry_batch", { spool_codes: [a, "FC-9999"], dry_temp_c: 50, dry_hours: 4 }],
      ["print_add", { name: "Clip", at: "2026-01-02", lines: [{ spool_code: "FC-9999", used_g: 3 }] }],
      ["print_list", { spool_code: "FC-9999" }],
    ] as const)
      expect(await refusalOf(name, input), name).toMatchObject({ code: "not_found", message });
  });

  it("an empty or a discarded spool is not listed, an opened one is", async () => {
    emptyTheShelf();
    const [sealed, open, empty, discarded] = codesOf(4);
    for (const [code, status] of [
      [open, "open"],
      [empty, "empty"],
      [discarded, "discarded"],
    ] as const)
      expect((await execute(getCapability("spool_update")!, { spool_code: code, status }, ctx)).ok).toBe(true);
    expect(await messageOf("FC-9999")).toBe(`Spool not found: FC-9999. Sealed and open spools: ${sealed}, ${open}`);
    // left out of the list, still found by its code
    expect((await execute(getCapability("spool_get")!, { spool_code: empty }, ctx)).ok).toBe(true);
  });

  it("20 codes are all named, from the 21st on only their number", async () => {
    emptyTheShelf();
    const codes = codesOf(20);
    expect(await messageOf("FC-9999")).toBe(`Spool not found: FC-9999. Sealed and open spools: ${codes.join(", ")}`);
    codes.push(...codesOf(1));
    expect(await messageOf("FC-9999")).toBe(
      `Spool not found: FC-9999. Sealed and open spools: ${codes.slice(0, 20).join(", ")} (+1 more, see spool_list)`,
    );
    codesOf(9);
    const message = await messageOf("FC-9999");
    expect(message).toContain("(+10 more, see spool_list)");
    expect(message.match(/FC-\d{4}/g)).toHaveLength(21); // the asked one and 20 listed
  });

  it("a very long unknown code is echoed cut to 40 characters", async () => {
    const message = await messageOf("X".repeat(5000));
    expect(message).toContain(`Spool not found: ${"X".repeat(40)}...`);
    expect(message).not.toContain("X".repeat(41));
  });

  it("the same text exists in Hungarian", () => {
    emptyTheShelf();
    const [a] = codesOf(1);
    let thrown: unknown;
    try {
      spoolIdByCode("FC-9999");
    } catch (e) {
      thrown = e;
    }
    expect(translateError(thrown, tFor("hu"))).toEqual([`Nincs ilyen tekercs: FC-9999. Bontatlan és nyitott tekercsek: ${a}`]);
  });
});
