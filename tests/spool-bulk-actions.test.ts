import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { bagSpoolsBulkAction, moveSpoolsBulkAction } from "@/app/spool-bulk-actions";
import { listLocations } from "@/server/locations";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { addSpool } from "@/server/stock";
import { moveSpools } from "@/server/stock/spool-move";
import { freshDb, place, removeDbs, whereIs } from "./locations-helpers";
import { noSpool } from "./capabilities-helpers";
import { profile } from "./helpers";

// The bulk move of the Locations page and of the catalog's table: a slot is never a target (the Slots tab loads a slot), and a
// refused move moves nothing. The page cache is not run here.

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
// a successful action ends in a redirect back to its page: the test reads the address it would go to
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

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

/** Runs the bag action and returns the address it redirects to (a success ends in one). */
async function baggedTo(fields: Record<string, string>, code: string): Promise<string> {
  const err = await bagSpoolsBulkAction(NO_STATE, form([code], { mode: "new", ...fields })).then(
    () => new Error("no redirect"),
    (e: Error) => e,
  );
  return err.message;
}

describe("the moves of a scanned spool go back to its page, and only to a page of this app", () => {
  it("a move from the spool page answers on that page, with the flash", async () => {
    place("Shelf", null, "shelf");
    const other = place("Drawer", null, "box");
    const pid = createProfile(profile());
    const spool = addSpool(pid, { ...noSpool, status: "open", location: "Shelf" });

    const err = await moveSpoolsBulkAction(NO_STATE, form([spool.code], { locationId: String(other), returnTo: `/s/${spool.code}` })).then(
      () => new Error("no redirect"),
      (e: Error) => e,
    );

    expect(err.message).toMatch(new RegExp(`^REDIRECT:/s/${spool.code}\\?ok=`));
    expect(whereIs(spool.id)).toEqual({ locationId: other, location: "Drawer" });
  });

  it("the button of a spool page that came out of a bag puts it back into that bag", async () => {
    place("Shelf", null, "shelf");
    const printer = place("Printer", null, "printer");
    const unit = place("Unit", printer, "ams");
    const slot = place("1", unit, "slot");
    const bag = place("Bag 0001", null, "vacbag");
    const pid = createProfile(profile());
    const spool = addSpool(pid, { ...noSpool, status: "sealed", location: "Bag 0001" });
    moveSpools({ moves: [{ spoolCode: spool.code, toLocationId: slot }] });
    expect(whereIs(spool.id).locationId).toBe(slot);

    const err = await moveSpoolsBulkAction(NO_STATE, form([spool.code], { locationId: String(bag), returnTo: `/s/${spool.code}` })).then(
      () => new Error("no redirect"),
      (e: Error) => e,
    );

    expect(err.message).toMatch(/^REDIRECT:\/s\//);
    expect(whereIs(spool.id)).toEqual({ locationId: bag, location: "Bag 0001" });
  });

  it("a return address that is not a page of this app is replaced by the catalog", async () => {
    place("Shelf", null, "shelf");
    const pid = createProfile(profile());
    const spool = addSpool(pid, { ...noSpool, status: "open", location: "Shelf" });

    for (const returnTo of ["https://example.invalid/s/FC-0001", "//example.invalid/s", "/s/FC-0001/../../admin", "/s/FC-0001?x=1#y"]) {
      const err = await moveSpoolsBulkAction(NO_STATE, form([spool.code], { locationId: "", returnTo })).then(
        () => new Error("no redirect"),
        (e: Error) => e,
      );
      expect(err.message).toMatch(/^REDIRECT:\/catalog\?view=spools&ok=/);
    }
  });
});

describe("the table's bag dialog makes the bag where the form says, under the name typed", () => {
  it("puts the bag under the place the form names", async () => {
    place("Shelf A", null, "shelf");
    const shelfB = place("Shelf B", null, "shelf");
    const pid = createProfile(profile());
    const spool = addSpool(pid, { ...noSpool, status: "open", location: "Shelf A" });

    const msg = await baggedTo({ parentId: String(shelfB) }, spool.code);

    expect(msg).toMatch(/^REDIRECT:/);
    const bag = listLocations().find((l) => l.id === whereIs(spool.id).locationId);
    expect(bag).toMatchObject({ kind: "vacbag", parentId: shelfB });
  });

  it("puts the bag where the spool is when the form names no place: not at the top level", async () => {
    const shelfA = place("Shelf A", null, "shelf");
    const pid = createProfile(profile());
    const spool = addSpool(pid, { ...noSpool, status: "open", location: "Shelf A" });

    // no parentId field at all: the dialog's start is the place the domain picks, and a dialog that picks none sends none
    await baggedTo({}, spool.code);

    const bag = listLocations().find((l) => l.id === whereIs(spool.id).locationId);
    expect(bag).toMatchObject({ kind: "vacbag", parentId: shelfA });
  });

  it("keeps the name typed in the dialog", async () => {
    place("Shelf A", null, "shelf");
    const pid = createProfile(profile());
    const spool = addSpool(pid, { ...noSpool, status: "open", location: "Shelf A" });

    await baggedTo({ name: "Vákuumzsák teszt" }, spool.code);

    const bag = listLocations().find((l) => l.id === whereIs(spool.id).locationId);
    expect(bag?.name).toBe("Vákuumzsák teszt");
  });
});
