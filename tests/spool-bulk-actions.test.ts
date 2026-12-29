import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { moveSpoolsBulkAction } from "@/app/spool-bulk-actions";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { addSpool } from "@/server/stock";
import { freshDb, place, removeDbs, whereIs } from "./locations-helpers";
import { noSpool } from "./capabilities-helpers";
import { profile } from "./helpers";

// The bulk move of the Locations page and of the catalog's table: a slot is never a target (the Slots tab loads a slot), and a
// refused move moves nothing. The page cache is not run here.

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));

beforeEach(() => {
  freshDb();
  setSetting("language", "en");
});
afterAll(removeDbs);

const NO_STATE = { errors: [] };

function form(codes: string[], fields: Record<string, string>): FormData {
  const fd = new FormData();
  fd.set("codes", JSON.stringify(codes));
  fd.set("returnTo", "/locations?id=1&page=1");
  for (const [key, value] of Object.entries(fields)) fd.set(key, value);
  return fd;
}

describe("the bulk move refuses a slot as its target", () => {
  it("answers with the error and moves nothing", async () => {
    const shelf = place("Shelf");
    const printer = place("Printer", null, "printer");
    const unit = place("Unit", printer, "ams");
    const slot = place("1", unit, "slot");
    const pid = createProfile(profile());
    const spool = addSpool(pid, { ...noSpool, status: "open", location: "Shelf" });

    const res = await moveSpoolsBulkAction(NO_STATE, form([spool.code], { locationId: String(slot) }));

    expect(res.errors.length).toBeGreaterThan(0);
    expect(res.errors[0]).toMatch(/Slots tab/);
    expect(whereIs(spool.id)).toEqual({ locationId: shelf, location: "Shelf" });
  });
});
