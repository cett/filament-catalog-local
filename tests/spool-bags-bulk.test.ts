import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { listLocations } from "@/server/locations";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { addSpool } from "@/server/stock";
import { createBag, moveIntoBag, openBags } from "@/server/stock/spool-bags";
import { freshDb, place, removeDbs, spoolRow, whereIs } from "./locations-helpers";
import { noSpool } from "./capabilities-helpers";
import { profile } from "./helpers";

// The bulk forms of the catalog's spool table: a ticked list goes into an existing bag (only sealed or open spools, only into a bag),
// and a list of bags opens all together or none.

beforeEach(() => {
  freshDb();
  setSetting("language", "en");
});
afterAll(removeDbs);

let seq = 0;
/** A spool with its code, at the given place text. */
function spool(location: string | null, status: "sealed" | "open" | "empty" | "discarded" = "sealed") {
  seq += 1;
  const pid = createProfile(profile({ sku: `BULK-${seq}` }));
  const id = addSpool(pid, { ...noSpool, status, location }).id;
  return { id, code: spoolRow(id).code };
}

describe("putting ticked spools into an existing bag", () => {
  it("moves sealed and open spools into the bag, in one batch", () => {
    const bag = place("Bag A", null, "vacbag");
    const a = spool(null, "sealed");
    const b = spool(null, "open");
    moveIntoBag([a.code, b.code], bag);
    expect(whereIs(a.id).locationId).toBe(bag);
    expect(whereIs(b.id).locationId).toBe(bag);
  });

  it("refuses a place that is not a bag, and writes nothing", () => {
    const shelf = place("Shelf");
    const a = spool(null, "sealed");
    expect(() => moveIntoBag([a.code], shelf)).toThrow();
    expect(whereIs(a.id).locationId).toBeNull();
  });

  it("refuses an empty spool, and moves none of the list", () => {
    const bag = place("Bag B", null, "vacbag");
    const good = spool(null, "sealed");
    const empty = spool(null, "empty");
    expect(() => moveIntoBag([good.code, empty.code], bag)).toThrow();
    expect(whereIs(good.id).locationId).toBeNull();
    expect(whereIs(empty.id).locationId).toBeNull();
  });
});

describe("opening ticked bags", () => {
  it("opens each bag: its spools go to its place and the bag is removed", () => {
    const shelf = place("Shelf");
    const bag = place("Bag C", shelf, "vacbag");
    const a = spool(null, "sealed");
    moveIntoBag([a.code], bag);
    expect(openBags([bag])).toBe(1);
    expect(listLocations().some((l) => l.id === bag)).toBe(false);
    expect(whereIs(a.id).locationId).toBe(shelf);
  });

  it("opens none when one of the bags is not a bag: the other bag stays as it was", () => {
    const bag = place("Bag D", null, "vacbag");
    const a = spool(null, "sealed");
    moveIntoBag([a.code], bag);
    const shelf = place("Shelf 2");
    expect(() => openBags([bag, shelf])).toThrow();
    expect(listLocations().some((l) => l.id === bag)).toBe(true);
    expect(whereIs(a.id).locationId).toBe(bag);
    expect(listLocations().some((l) => l.id === shelf)).toBe(true);
  });

  it("opens a bag made by the bulk form under the place it was given", () => {
    const shelf = place("Shelf 3");
    const a = spool(null, "sealed");
    const made = createBag({ spoolCodes: [a.code], parentId: shelf });
    expect(listLocations().find((l) => l.id === made.locationId)).toMatchObject({ kind: "vacbag", parentId: shelf });
    openBags([made.locationId]);
    expect(whereIs(a.id).locationId).toBe(shelf);
  });
});
