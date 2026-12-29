import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { execute, getCapability, type CapabilityContext } from "@/server/capabilities";
import { listPrintFilterChoices, listPrints, type PrintListOptions } from "@/server/prints";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { addSpool } from "@/server/stock";
import { createPrint } from "@/server/stock/prints";
import { profile } from "./helpers";

// The drill-down of a cost line: the print list with `group` reads the same usage rows as the costs page, so the count of a
// line and the count of its list agree under every filter. Without `group` the list keeps looking at the print as listed.

const noSpool = {
  status: "sealed",
  initialWeightG: 20000,
  remainingG: null,
  remainingOrigin: null,
  receivedAt: null,
  openedAt: null,
  location: null,
  storageMethod: null,
  code: null,
  notes: null,
  moistureState: null,
} as const;

const db = () => getDb();
const ctx: CapabilityContext = { source: "mcp", actor: "agent-a" };

let sku = 0;
function spool(over: { materialFamily: string; manufacturer: string; colorName: string }, demo = false) {
  sku += 1;
  const profileId = createProfile(profile({ sku: `DRL-${sku}`, ...over }));
  const id = addSpool(profileId, { ...noSpool }).id;
  if (demo) db().update(schema.spools).set({ isDemo: true }).where(eq(schema.spools.id, id)).run();
  return { id, profileId };
}

function print(
  over: { name?: string; project?: string | null; failed?: boolean; printer?: number },
  events: [spoolId: number, at: string][],
) {
  const id = createPrint(db(), { name: over.name ?? "Part", project: over.project ?? null, note: null, failed: over.failed ?? false });
  if (over.printer !== undefined) db().update(schema.prints).set({ printerProfileId: over.printer }).where(eq(schema.prints.id, id)).run();
  for (const [spoolId, at] of events)
    db().insert(schema.spoolEvents).values({ spoolId, type: "print_use", at, deltaG: -10, printId: id }).run();
  return id;
}

const printer = (name: string) =>
  db().insert(schema.printerProfiles).values({ name, active: true }).returning({ id: schema.printerProfiles.id }).get().id;

let red: { id: number; profileId: number };
let blue: { id: number; profileId: number };
let printers: [number, number];
let ids: { both: number; twoMonths: number; failed: number; demo: number; named: number; plain: number };

beforeAll(() => setSetting("language", "en"));
beforeEach(() => {
  db().delete(schema.spoolEvents).run();
  db().delete(schema.spools).run();
  db().delete(schema.prints).run();
  red = spool({ materialFamily: "PLA", manufacturer: "MakerOne", colorName: "Red" });
  blue = spool({ materialFamily: "PETG", manufacturer: "MakerTwo", colorName: "Blue" });
  const demo = spool({ materialFamily: "PLA", manufacturer: "MakerOne", colorName: "Red" }, true);
  printers = [printer("Left"), printer("Right")];
  ids = {
    // two filaments that differ in material, maker, profile and colour
    both: print({ project: "Garage", printer: printers[0] }, [
      [red.id, "2026-07-10"],
      [blue.id, "2026-07-10"],
    ]),
    // logged in two months: the list dates it by the later one
    twoMonths: print({ project: "Garage", printer: printers[0] }, [
      [red.id, "2026-06-15"],
      [red.id, "2026-08-15"],
    ]),
    failed: print({ project: "Garage", printer: printers[1], failed: true }, [[blue.id, "2026-08-20"]]),
    // a demo spool beside real data: the costs page leaves it out
    demo: print({ project: "Garage", printer: printers[1] }, [[demo.id, "2026-07-11"]]),
    named: print({ name: "Vase", printer: printers[1] }, [[red.id, "2026-07-12"]]),
    plain: print({ name: "Vase", project: "Attic" }, [[blue.id, "2026-06-20"]]),
  };
});

const listed = (opts: PrintListOptions) =>
  listPrints(db(), opts)
    .map((r) => r.id)
    .sort((a, b) => a - b);
const sorted = (...list: number[]) => [...list].sort((a, b) => a - b);

const ok = async (name: string, input: unknown) => {
  const r = await execute(getCapability(name)!, input, ctx);
  expect(r).toMatchObject({ ok: true });
  return (r as { ok: true; value: unknown }).value as Record<string, unknown>;
};
const linesOf = async (filter: Record<string, unknown>) =>
  ((await ok("costs_projects", { period: "all", ...filter })).projects as { items: { key: string; prints: number }[] }).items;

describe("the drill-down of a cost line", () => {
  it("counts exactly the line's prints under every filter, alone and in pairs", async () => {
    const filters = (): Record<string, unknown>[] => [
      { from: "2026-07-01" },
      { to: "2026-06-30" },
      { from: "2026-07-01", to: "2026-07-31" },
      { material: "PLA" },
      { maker: "MakerTwo" },
      { printer_profile_id: printers[0] },
      { profile_id: blue.profileId },
      { color: "Red" },
      { outcome: "ok" },
      { outcome: "failed" },
    ];
    const cases: Record<string, unknown>[] = [{}, ...filters()];
    for (const [i, a] of filters().entries()) for (const b of filters().slice(i + 1)) cases.push({ ...a, ...b });
    const keys = (await linesOf({})).map((l) => l.key);
    expect(keys.sort()).toEqual(["n:vase", "p:attic", "p:garage"]);
    let compared = 0;
    for (const filter of cases) {
      // a pair of dates that ends before it starts is refused by both reads
      if (typeof filter.from === "string" && typeof filter.to === "string" && filter.from > filter.to) continue;
      const lines = await linesOf(filter);
      for (const key of keys) {
        const want = lines.find((l) => l.key === key)?.prints ?? 0;
        const got = await ok("print_list", { ...filter, group: key });
        expect({ filter, key, total: got.total }).toEqual({ filter, key, total: want });
        compared += 1;
      }
    }
    expect(compared).toBeGreaterThan(150);
  });

  it("dates a print by each logged use, not by its latest one", () => {
    expect(listed({ group: "p:garage", to: "2026-06-30" })).toEqual([ids.twoMonths]);
  });

  it("wants one logged use that matches every filter", () => {
    expect(listed({ group: "p:garage", material: "PLA", maker: "MakerTwo" })).toEqual([]);
    expect(listed({ group: "p:garage", profileId: red.profileId, color: "Blue" })).toEqual([]);
    expect(listed({ material: "PLA", maker: "MakerTwo" })).toEqual([ids.both]);
    expect(listed({ profileId: red.profileId, color: "Blue" })).toEqual([ids.both]);
  });

  it("leaves the demo spools out as the costs page does; the plain list keeps them", () => {
    expect(listed({ group: "p:garage" })).toEqual(sorted(ids.both, ids.twoMonths, ids.failed));
    expect(listed({ project: "Garage" })).toEqual(sorted(ids.both, ids.twoMonths, ids.failed, ids.demo));
  });

  it("is only narrowed by the search, the spool, the unknown cost, failed only and the project", () => {
    const group = "p:garage";
    expect(listed({ group, spoolId: blue.id })).toEqual(sorted(ids.both, ids.failed));
    expect(listed({ group, failedOnly: true })).toEqual([ids.failed]);
    expect(listed({ group, q: "nothing" })).toEqual([]);
    expect(listed({ group, costUnknown: true })).toHaveLength(3);
    expect(listed({ group, project: "Attic" })).toEqual([]);
  });

  it("keeps the whole print's date, grams and cost on its row", () => {
    expect(listPrints(db(), { group: "p:garage", to: "2026-06-30" })).toMatchObject([{ at: "2026-08-15", usedG: 20 }]);
  });
});

describe("the new filters without a group", () => {
  it("dates a print by its latest event, as before", () => {
    expect(listed({ to: "2026-06-30" })).toEqual([ids.plain]);
  });

  it("filters by printer, profile, colour and outcome", () => {
    expect(listed({ printerProfileId: printers[1] })).toEqual(sorted(ids.failed, ids.demo, ids.named));
    expect(listed({ profileId: blue.profileId })).toEqual(sorted(ids.both, ids.failed, ids.plain));
    expect(listed({ color: "Blue" })).toEqual(sorted(ids.both, ids.failed, ids.plain));
    expect(listed({ color: "blue" })).toEqual([]);
    expect(listed({ outcome: "failed" })).toEqual([ids.failed]);
    expect(listed({ outcome: "ok" })).toHaveLength(5);
    expect(listed({ outcome: "all" })).toHaveLength(6);
  });

  it("gives an empty list for an unknown printer or profile, with and without a group", () => {
    for (const opts of [{ printerProfileId: 987654 }, { profileId: 987654 }]) {
      expect(listed(opts)).toEqual([]);
      expect(listed({ ...opts, group: "p:garage" })).toEqual([]);
    }
  });

  it("offers the profiles and colours of the prints", () => {
    const choices = listPrintFilterChoices(db());
    expect(choices.colors).toEqual(["Blue", "Red"]);
    expect(choices.profiles.map(([id]) => id)).toContain(red.profileId);
    expect(choices.profiles.map(([id]) => id)).toContain(blue.profileId);
    expect(choices.profiles.every(([, label]) => label !== "")).toBe(true);
  });
});

describe("print_list", () => {
  it("takes the new filters", async () => {
    const total = async (input: Record<string, unknown>) => (await ok("print_list", input)).total;
    expect(await total({ printer_profile_id: printers[1] })).toBe(3);
    expect(await total({ profile_id: blue.profileId })).toBe(3);
    expect(await total({ color: " Blue " })).toBe(3);
    expect(await total({ color: "" })).toBe(6);
    expect(await total({ outcome: "failed" })).toBe(1);
    expect(await total({ failed_only: true, outcome: "failed" })).toBe(1);
    expect(await total({ failed_only: true, outcome: "all" })).toBe(1);
  });

  it("refuses failed_only with outcome ok, and an empty group", async () => {
    for (const input of [{ failed_only: true, outcome: "ok" }, { group: "" }])
      expect(await execute(getCapability("print_list")!, input, ctx)).toMatchObject({ ok: false, error: { code: "invalid_input" } });
  });
});
