import { asc, eq, like } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getDb, schema as S, type DB } from "@/db/client";
import { AppError } from "@/i18n/errors";
import { suggestDrying } from "@/lib/dry-suggestion";
import { todayIso } from "@/lib/format";
import { nearestBound } from "@/lib/location-rules";
import { createApiToken } from "@/server/api-tokens/store";
import { execute, getCapability, type CapabilityContext } from "@/server/capabilities";
import { addDryer, deleteDryer } from "@/server/equipment";
import { exportJson } from "@/server/export/json-export";
import { importJsonExport } from "@/server/export/import-json";
import { createLocation, updateLocation } from "@/server/locations";
import { createProfile } from "@/server/profiles";
import { dryAtPlace, dryAtPlaceFromForm } from "@/server/stock/dry-at-place";
import { createBag } from "@/server/stock/spool-bags";
import { newSpool } from "./capabilities-helpers";
import { profile } from "./helpers";

let db: DB;
let profileId: number;
const ctx: CapabilityContext = { source: "mcp", actor: "agent-a" };
/** Calls a capability as an agent would; a refusal throws with its code and key. */
async function run(name: string, input: unknown) {
  const r = await execute(getCapability(name)!, input, ctx);
  if (!r.ok) throw new Error(`${name}: ${JSON.stringify(r.error)}`);
  return r.value;
}

beforeAll(() => {
  db = getDb();
  profileId = createProfile(profile());
});

beforeEach(() => {
  for (const table of [S.spoolEvents, S.spools]) db.delete(table).run();
  // a place cannot be removed while another one stands in it
  db.update(S.locations).set({ parentId: null }).run();
  for (const table of [S.locations, S.dryerProfiles]) db.delete(table).run();
});

const place = (name: string, extra: Partial<Parameters<typeof createLocation>[0]> = {}) =>
  createLocation({ name, kind: "other", ...extra }).id;
const spool = (locationId: number | null, status: "sealed" | "open" | "empty" | "discarded" = "open") => {
  const made = newSpool({ status }, profileId);
  db.update(S.spools).set({ locationId }).where(eq(S.spools.id, made.id)).run();
  return made.code;
};
const drying = (over: object = {}) => ({ type: "dry" as const, at: todayIso(), dryTempC: 50, dryHours: 4, note: null, ...base, ...over });
const base = { remainingG: null, usedG: null, newStatus: null };
const events = () => db.select().from(S.spoolEvents).all();
const dryLines = () =>
  db.select().from(S.auditEvents).where(like(S.auditEvents.summary, "spool_dry_batch %")).orderBy(asc(S.auditEvents.id)).all();
const keyOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof AppError) return e.key;
    throw e;
  }
  return null;
};

describe("the dryer of a place", () => {
  const nodes = new Map(
    [
      { id: 1, parentId: null, dryerProfileId: 7 },
      { id: 2, parentId: 1, dryerProfileId: null },
      { id: 3, parentId: 2, dryerProfileId: 8 },
      { id: 4, parentId: null, dryerProfileId: null },
    ].map((n) => [n.id, n]),
  );

  it("is its own, else that of the closest place above, else none", () => {
    expect(nearestBound(nodes, 3)?.id).toBe(3);
    expect(nearestBound(nodes, 2)?.id).toBe(1);
    expect(nearestBound(nodes, 4)).toBeNull();
    expect(nearestBound(nodes, 99)).toBeNull();
  });

  it("a loop in the tree ends", () => {
    const loop = new Map([[1, { id: 1, parentId: 1, dryerProfileId: null }]]);
    expect(nearestBound(loop, 1)).toBeNull();
  });
});

describe("the binding", () => {
  it("is set, kept by a save that does not name it, and removed with null", async () => {
    const dryer = addDryer({ name: "A" }).id;
    const made = (await run("location_save", { name: "Box", kind: "box", dryer_profile_id: dryer })) as { location: { id: number } };
    const id = made.location.id;
    const bound = () => db.select().from(S.locations).where(eq(S.locations.id, id)).get()!.dryerProfileId;
    expect(bound()).toBe(dryer);
    await run("location_save", { location_id: id, name: "Box 2", kind: "box" });
    expect(bound()).toBe(dryer);
    await run("location_save", { location_id: id, name: "Box 2", kind: "box", dryer_profile_id: null });
    expect(bound()).toBeNull();
  });

  it("an unknown dryer writes nothing, on a new place and on a change", async () => {
    await expect(run("location_save", { name: "Box", kind: "box", dryer_profile_id: 9999 })).rejects.toThrow();
    expect(db.select().from(S.locations).all()).toHaveLength(0);
    const id = place("Shelf");
    expect(keyOf(() => updateLocation(id, { name: "Renamed", dryerProfileId: 9999 }))).toBe("location.error.equipmentUnknown");
    expect(db.select().from(S.locations).where(eq(S.locations.id, id)).get()!.name).toBe("Shelf");
  });

  it("goes with its dryer, the place stays, and the delete says how many there were", () => {
    const dryer = addDryer({ name: "A" }).id;
    const other = addDryer({ name: "B" }).id;
    place("One", { dryerProfileId: dryer });
    place("Two", { dryerProfileId: dryer });
    place("Three", { dryerProfileId: other });
    expect(deleteDryer(dryer)).toEqual({ deleted: true, unlinkedLocations: 2 });
    expect(
      db
        .select()
        .from(S.locations)
        .all()
        .map((l) => l.dryerProfileId)
        .sort(),
    ).toEqual([other, null, null]);
  });

  it("the delete capability answers with the number of places that were bound", async () => {
    const bound = addDryer({ name: "A" }).id;
    const unbound = addDryer({ name: "B" }).id;
    place("One", { dryerProfileId: bound });
    place("Two", { dryerProfileId: bound });
    expect(await run("equipment_dryer_delete", { dryer_id: unbound, confirm: true })).toEqual({ deleted: true, unlinked_locations: 0 });
    expect(await run("equipment_dryer_delete", { dryer_id: bound, confirm: true })).toEqual({ deleted: true, unlinked_locations: 2 });
  });
});

describe("drying from a place", () => {
  const unit = (maxC: number | null = 65) => {
    const dryer = addDryer({ name: "A", maxC }).id;
    const top = place("Unit", { dryerProfileId: dryer });
    return { top, below: place("Slot", { parentId: top, kind: "slot" }) };
  };

  it("takes the sealed and open spools of the place and below it, one log line each, and moves nothing", async () => {
    const { top, below } = unit();
    const codes = [spool(top, "sealed"), spool(below, "open")];
    spool(top, "empty");
    spool(top, "discarded");
    spool(null);
    const before = dryLines().length;
    const out = (await run("spool_dry_batch", { location_id: top, dry_temp_c: 65, dry_hours: 4 })) as { spools: unknown[] };
    expect(out.spools).toHaveLength(2);
    expect(events().filter((e) => e.type === "dry")).toHaveLength(2);
    expect(
      dryLines()
        .slice(before)
        .map((l) => l.summary),
    ).toEqual([...codes].sort().map((c) => `spool_dry_batch ${c}`));
    expect(db.select().from(S.spools).where(eq(S.spools.code, codes[1])).get()!.locationId).toBe(below);
  });

  it("takes a spool in a bag standing in the place, and leaves it in the bag", async () => {
    const { top } = unit();
    const code = spool(top, "sealed");
    const bag = createBag({ spoolCodes: [code], parentId: top }).locationId;
    const out = (await run("spool_dry_batch", { location_id: top, dry_temp_c: 50, dry_hours: 4 })) as { spools: unknown[] };
    expect(out.spools).toHaveLength(1);
    expect(events().filter((e) => e.type === "dry")).toHaveLength(1);
    expect(db.select().from(S.spools).where(eq(S.spools.code, code)).get()!.locationId).toBe(bag);
  });

  it("refuses a temperature above what the dryer reaches, for spools from elsewhere too, and writes nothing", () => {
    const { top, below } = unit(60);
    spool(top);
    const outside = spool(null);
    expect(keyOf(() => dryAtPlace(top, null, drying({ dryTempC: 61 })))).toBe("location.error.dryerTooHot");
    // a place under the unit is held to the same dryer
    expect(keyOf(() => dryAtPlace(below, [outside], drying({ dryTempC: 61 })))).toBe("location.error.dryerTooHot");
    expect(events()).toHaveLength(0);
    dryAtPlace(top, [outside], drying({ dryTempC: 60 }));
    expect(events()).toHaveLength(1);
  });

  it("has no limit where the dryer states none or the place has no dryer", () => {
    const { top } = unit(null);
    spool(top);
    dryAtPlace(top, null, drying({ dryTempC: 150 }));
    const bare = place("Bare");
    spool(bare);
    dryAtPlace(bare, null, drying({ dryTempC: 150 }));
    expect(events()).toHaveLength(2);
  });

  it("takes 1 to 50 spools", () => {
    const { top } = unit();
    expect(keyOf(() => dryAtPlace(top, null, drying()))).toBe("location.error.dryCount");
    for (let i = 0; i < 50; i++) spool(top);
    expect(dryAtPlace(top, null, drying())).toHaveLength(50);
    db.delete(S.spoolEvents).run();
    spool(top);
    expect(keyOf(() => dryAtPlace(top, null, drying()))).toBe("location.error.dryCount");
    expect(events()).toHaveLength(0);
  });

  it("a spool with a later event refuses the whole batch and is named", () => {
    const { top } = unit();
    spool(top);
    const later = spool(top);
    dryAtPlace(top, [later], drying());
    const old = drying({ at: "2020-01-01" });
    try {
      dryAtPlace(top, null, old);
      expect.unreachable();
    } catch (e) {
      expect((e as AppError).key).toBe("stock.error.batchBackdated");
      expect((e as AppError).params).toEqual({ code: later });
    }
    expect(events()).toHaveLength(1);
  });

  it("the form refuses a day that has not come", () => {
    const { top } = unit();
    const code = spool(top);
    expect(keyOf(() => dryAtPlaceFromForm(top, [code], drying({ at: "2999-01-01" })))).toBe("location.error.dryFuture");
    expect(events()).toHaveLength(0);
  });

  it("takes exactly one of spool_codes and location_id, and a repeated client_ref writes once", async () => {
    const { top } = unit();
    const code = spool(top);
    const values = { dry_temp_c: 50, dry_hours: 4 };
    await expect(run("spool_dry_batch", values)).rejects.toThrow();
    await expect(run("spool_dry_batch", { ...values, spool_codes: [code], location_id: top })).rejects.toThrow();
    await expect(run("spool_dry_batch", { ...values, location_id: 9999 })).rejects.toThrow();
    expect(events()).toHaveLength(0);
    const token: CapabilityContext = { ...ctx, tokenId: createApiToken("agent-a").id };
    const call = () => execute(getCapability("spool_dry_batch")!, { ...values, location_id: top, client_ref: "dry-1" }, token);
    await call();
    await call();
    expect(events()).toHaveLength(1);
  });
});

describe("the suggestion of a drying", () => {
  it("takes the lowest temperature and the longest time, leaving out what a profile does not state", () => {
    const out = suggestDrying(
      [
        { tempC: 55, hours: 4 },
        { tempC: 70, hours: null },
        { tempC: null, hours: 8 },
      ],
      null,
    );
    expect(out).toEqual({ tempC: 55, hours: 8, capped: false, noTemp: 1, mixed: true });
  });

  it("is cut to what the dryer reaches", () => {
    expect(suggestDrying([{ tempC: 80, hours: 6 }], 65)).toMatchObject({ tempC: 65, capped: true, mixed: false });
    expect(suggestDrying([{ tempC: 65, hours: 6 }], 65)).toMatchObject({ tempC: 65, capped: false });
  });

  it("is empty when nothing states a value", () => {
    expect(suggestDrying([{ tempC: null, hours: null }], 65)).toMatchObject({ tempC: null, hours: null, noTemp: 1 });
    expect(suggestDrying([], 65)).toMatchObject({ tempC: null, hours: null, noTemp: 0 });
  });
});

describe("export and import of the dryers", () => {
  const dryers = () =>
    db
      .select({ name: S.dryerProfiles.name, maxC: S.dryerProfiles.maxC, active: S.dryerProfiles.active, id: S.dryerProfiles.id })
      .from(S.dryerProfiles)
      .orderBy(asc(S.dryerProfiles.id))
      .all();
  const emptied = () => {
    db.delete(S.locations).run();
    db.delete(S.dryerProfiles).run();
  };
  const exported = () => JSON.parse(JSON.stringify(exportJson())) as Record<string, unknown>;

  it("keeps the dryers, the default one and the binding of a place, and a second import adds nothing", () => {
    addDryer({ name: "First", maxC: 60 });
    const second = addDryer({ name: "Second", maxC: 70 }).id;
    db.update(S.dryerProfiles).set({ active: false }).run();
    db.update(S.dryerProfiles).set({ active: true }).where(eq(S.dryerProfiles.id, second)).run();
    place("Unit", { dryerProfileId: second });
    const file = exported();
    emptied();
    expect(importJsonExport(file).errors).toEqual([]);
    expect(importJsonExport(file).errors).toEqual([]);
    expect(dryers().map((d) => [d.name, d.maxC, d.active])).toEqual([
      ["First", 60, false],
      ["Second", 70, true],
    ]);
    const unit = db.select().from(S.locations).all();
    expect(unit).toHaveLength(1);
    expect(unit[0].dryerProfileId).toBe(dryers()[1].id);
  });

  it("matches a name whatever its case, overwrites nothing and leaves the stored default", () => {
    addDryer({ name: "Box Dryer", maxC: 70 });
    const file = exported();
    file.locations = [{ ref: 1, name: "Unit", kind: "other", dryer: "box dryer" }];
    emptied();
    const mine = addDryer({ name: " BOX DRYER", maxC: 55 }).id;
    expect(importJsonExport(file).errors).toEqual([]);
    expect(dryers()).toEqual([{ id: mine, name: "BOX DRYER", maxC: 55, active: true }]);
    expect(db.select().from(S.locations).get()!.dryerProfileId).toBe(mine);
  });

  it("takes a nameless dryer into an empty list only, and names a row that breaks a rule", () => {
    const file = exported();
    file.dryers = [{ max_c: 60 }, { name: "Hot", max_c: 9000 }, { name: "Good" }];
    emptied();
    const report = importJsonExport(file);
    expect(report.errors).toHaveLength(1);
    expect(report.errors[0]).toContain("2");
    expect(dryers().map((d) => [d.name, d.active])).toEqual([
      [null, true],
      ["Good", false],
    ]);
    importJsonExport(file);
    expect(dryers()).toHaveLength(2);
  });

  it("a file without dryers loads as before", () => {
    const file = exported();
    delete file.dryers;
    expect(importJsonExport(file).errors).toEqual([]);
    expect(dryers()).toEqual([]);
  });
});
