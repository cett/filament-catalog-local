import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { spoolStatesOf } from "@/server/capabilities/spool-read";
import { addSpool } from "@/server/stock";
import { profile } from "./helpers";
import { noSpool } from "./capabilities-helpers";
import { codeOf, dump, keyOf, okOf, read } from "./capabilities-read-helpers";

// The spool reads: the stock list with its filters, one window at a time, and one spool with its event history, named by its code.
// This file seeds the only spools, so the counts are exact. The reads must leave the database alone.

type Page<T> = { total: number; offset: number; limit: number; has_more: boolean; items: T[] };
type Spool = {
  code: string;
  status: string;
  stockG: number | null;
  stockBasis: string;
  location: string | null;
  isDemo: boolean;
  profile: { id: number; manufacturer: string; productName: string };
};

let aId = 0;
let bId = 0;
const codes: Record<string, string> = {};

beforeAll(async () => {
  setSetting("language", "en");
  aId = createProfile(profile({ manufacturer: "Maker-A", productName: "Alpha", sku: "SR-A" }));
  bId = createProfile(profile({ manufacturer: "Maker-B", productName: "Beta", sku: "SR-B" }));
  const mk = (key: string, pid: number, over: Partial<typeof noSpool>) => {
    const s = addSpool(pid, { ...noSpool, initialWeightG: 1000, ...over });
    codes[key] = s.code;
    return s;
  };
  const sealed = mk("sealed", aId, { status: "sealed", location: "Shelf 1" });
  const open = mk("open", aId, { status: "open", remainingG: 400, remainingOrigin: "measured", location: "shelf 1" });
  mk("empty", bId, { status: "empty", remainingG: 0, remainingOrigin: "measured" });
  const demo = mk("demo", bId, { status: "sealed" });
  getDb().update(schema.spools).set({ isDemo: true }).where(eq(schema.spools.id, demo.id)).run();
  // events through the writer: a measurement and a drying, so the history has two rows with different dates
  // the second spool has an event of its own (a drying with other figures), so a history that is not cut to its spool shows
  for (const input of [
    { spool_code: sealed.code, type: "dry", at: "2026-08-03", dry_temp_c: 60, dry_hours: 8 },
    { spool_code: open.code, type: "measure", at: "2026-08-01", remaining_g: 450 },
    { spool_code: open.code, type: "dry", at: "2026-08-05", dry_temp_c: 50, dry_hours: 6 },
  ])
    expect((await read("spool_event_add", input)).ok).toBe(true);
});

const codesOf = (v: Page<Spool>) => v.items.map((s) => s.code);

describe("spool_list", () => {
  it("lists every spool ordered by code, with its profile and where the stock figure comes from", async () => {
    const v = await okOf<Page<Spool>>("spool_list");
    expect(v).toMatchObject({ total: 4, offset: 0, limit: 50, has_more: false });
    expect(codesOf(v)).toEqual(Object.values(codes).sort());
    const open = v.items.find((s) => s.code === codes.open)!;
    expect(open).toMatchObject({
      status: "open",
      stockBasis: "measured",
      location: "shelf 1",
      profile: { id: aId, manufacturer: "Maker-A", productName: "Alpha" },
    });
    expect(v.items.find((s) => s.code === codes.sealed)).toMatchObject({ stockG: 1000, stockBasis: "nominal" });
    expect(v.items.find((s) => s.code === codes.demo)!.isDemo).toBe(true);
  });

  it("leaves out the database internals", async () => {
    const v = await okOf<Page<Spool>>("spool_list");
    const text = JSON.stringify(v);
    expect(text).not.toContain("purchaseItemId");
    expect(text).not.toContain("updatedAt");
    // a spool is named by its code: no item carries an id of its own, and only the profile block carries one (the profile's)
    for (const item of v.items) {
      expect(Object.keys(item)).not.toContain("id");
      expect(Object.keys(item.profile).sort()).toEqual(["colorName", "id", "manufacturer", "productName"]);
    }
  });

  it("cuts a window: limit, offset, the total and has_more", async () => {
    const a = await okOf<Page<Spool>>("spool_list", { limit: 3 });
    expect(a).toMatchObject({ total: 4, limit: 3, has_more: true });
    expect(a.items).toHaveLength(3);
    const b = await okOf<Page<Spool>>("spool_list", { limit: 3, offset: 3 });
    expect(b).toMatchObject({ offset: 3, has_more: false });
    expect(b.items).toHaveLength(1);
    expect([...codesOf(a), ...codesOf(b)]).toEqual(Object.values(codes).sort());
  });

  it("filters by status, location (case blind), profile and demo", async () => {
    expect(codesOf(await okOf("spool_list", { status: "open" }))).toEqual([codes.open]);
    expect(codesOf(await okOf("spool_list", { location: "SHELF 1" })).sort()).toEqual([codes.sealed, codes.open].sort());
    expect(codesOf(await okOf("spool_list", { profile_id: bId })).sort()).toEqual([codes.empty, codes.demo].sort());
    expect(codesOf(await okOf("spool_list", { hide_demo: true }))).not.toContain(codes.demo);
    expect((await okOf<Page<Spool>>("spool_list", { status: "discarded" })).total).toBe(0);
  });

  it("refuses a limit out of range, a bad status, a bad id and a negative offset", async () => {
    for (const bad of [{ limit: 0 }, { limit: 201 }, { offset: -1 }, { status: "lost" }, { profile_id: 0 }, { location: " " }])
      expect(await codeOf("spool_list", bad)).toBe("invalid_input");
    expect((await okOf<Page<Spool>>("spool_list", { limit: 200 })).limit).toBe(200);
  });
});

describe("spool_get", () => {
  it("returns the spool by its code with its events, newest first", async () => {
    const v = await okOf<Spool & { events: { type: string; at: string; remainingG: number | null; dryTempC: number | null }[] }>(
      "spool_get",
      {
        spool_code: codes.open,
      },
    );
    expect(v).toMatchObject({ code: codes.open, status: "open", profile: { id: aId } });
    expect(v.events.map((e) => [e.type, e.at])).toEqual([
      ["dry", "2026-08-05"],
      ["measure", "2026-08-01"],
    ]);
    expect(v.events[0]).toMatchObject({ dryTempC: 50 });
    expect(v.events[1]).toMatchObject({ remainingG: 450 });
  });

  it("gives a spool its own events only: each spool's history is exactly its own rows", async () => {
    type Ev = { type: string; at: string; dryTempC: number | null; dryHours: number | null };
    const open = await okOf<{ events: Ev[] }>("spool_get", { spool_code: codes.open });
    const sealed = await okOf<{ events: Ev[] }>("spool_get", { spool_code: codes.sealed });
    const untouched = await okOf<{ events: Ev[] }>("spool_get", { spool_code: codes.empty });
    // the sealed spool's drying (60 C, 8 h, 08-03) is not in the open spool's history, and the open spool's two rows are not in its
    expect(open.events.map((e) => [e.type, e.at, e.dryTempC, e.dryHours])).toEqual([
      ["dry", "2026-08-05", 50, 6],
      ["measure", "2026-08-01", null, null],
    ]);
    expect(sealed.events.map((e) => [e.type, e.at, e.dryTempC, e.dryHours])).toEqual([["dry", "2026-08-03", 60, 8]]);
    // a spool with no event has an empty history, not the events of the others
    expect(untouched.events).toEqual([]);
  });

  it("names the spool by its code only: no id of the spool at the top or in an event row", async () => {
    const v = await okOf<{ events: Record<string, unknown>[] }>("spool_get", { spool_code: codes.open });
    expect(Object.keys(v)).not.toContain("id");
    expect(Object.keys(v)).not.toContain("spoolId");
    for (const e of v.events) expect(Object.keys(e)).not.toContain("spoolId");
  });

  it("is not_found for an unknown code and invalid_input for a missing or empty one", async () => {
    expect(await codeOf("spool_get", { spool_code: "FC-9999" })).toBe("not_found");
    // the shelf may hold spools or not, the two have their own text
    expect(await keyOf("spool_get", { spool_code: "FC-9999" })).toMatch(/^stock\.error\.spoolCodeNotFound/);
    for (const bad of [{}, { spool_code: "" }, { spool_code: 5 }, { spool_id: 1 }])
      expect(await codeOf("spool_get", bad)).toBe("invalid_input");
  });
});

describe("the spool reads write nothing", () => {
  it("the database is the same after every read, with the inputs the tests use", async () => {
    const before = dump();
    for (const [name, input] of [
      ["spool_list", {}],
      ["spool_list", { status: "open", location: "shelf 1", limit: 1, offset: 0, hide_demo: true }],
      ["spool_get", { spool_code: codes.open }],
      ["spool_get", { spool_code: "FC-9999" }],
    ] as const)
      await read(name, input);
    expect(dump()).toBe(before);
  });
});

describe("spoolStatesOf: the state a writer returns after its call", () => {
  it("is the state spool_get shows, field for field, in the order of the ids, with no database id or log column", async () => {
    const ids = getDb()
      .select({ id: schema.spools.id, code: schema.spools.code })
      .from(schema.spools)
      .all()
      .filter((s) => [codes.open, codes.sealed].includes(s.code))
      .sort((x, y) => (x.code === codes.sealed ? -1 : 1) - (y.code === codes.sealed ? -1 : 1));
    const states = spoolStatesOf(ids.map((s) => s.id));
    expect(states.map((s) => s.code)).toEqual(ids.map((s) => s.code));
    for (const s of states) {
      const full = await okOf<Record<string, unknown>>("spool_get", { spool_code: s.code });
      for (const [k, v] of Object.entries(s)) expect(full[k], `${s.code}.${k}`).toEqual(v);
      for (const internal of ["id", "spoolId", "profileId", "createdAt", "updatedAt", "purchaseItemId"])
        expect(s).not.toHaveProperty(internal);
    }
  });

  it("the same id twice gives the same state twice, and nothing is written", () => {
    const id = getDb().select({ id: schema.spools.id }).from(schema.spools).where(eq(schema.spools.code, codes.open!)).get()!.id;
    const before = dump();
    const states = spoolStatesOf([id, id]);
    expect(states).toHaveLength(2);
    expect(states[0]).toEqual(states[1]);
    expect(dump()).toBe(before);
  });
});
