import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addSpoolAction,
  applyPurchaseUpdateAction,
  createPurchaseAction,
  previewPurchaseUpdateAction,
  updateSpoolAction,
} from "@/app/actions";
import FilamentPage from "@/app/filaments/[id]/page";
import NewPurchasePage from "@/app/purchases/new/page";
import { getDb, schema } from "@/db/client";
import { tFor } from "@/i18n/core";
import { pickerPlaces } from "@/server/location-view";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { addSpool, createPurchase, deleteSpool, lastUsedLocationId, updateSpool } from "@/server/stock";
import { noSpool } from "./capabilities-helpers";
import { profile } from "./helpers";
import { freshDb, movesOf, place, removeDbs, whereIs } from "./locations-helpers";
import { routerStub } from "./next-stubs";
import { renderPage } from "./render-page";

// The server side of the place picker: what it is handed (the places, the place used last), what the form actions read from it
// and what the two pages draw with and without a tree.

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  usePathname: () => "/",
  useRouter: () => routerStub(),
  useSearchParams: () => new URLSearchParams(),
}));

const t = tFor("en");
let pid = 0;

beforeEach(() => {
  freshDb();
  setSetting("language", "en");
  pid = createProfile(profile());
});
afterAll(removeDbs);

async function redirectOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    const m = /^REDIRECT:(.*)$/.exec((e as Error).message);
    if (m) return decodeURIComponent(m[1]);
    throw e;
  }
  throw new Error("expected a redirect");
}
function form(values: Record<string, string | number>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.append(k, String(v));
  return fd;
}
/** The spool form as the picker sends it: `locationId` OR `location`. */
const spoolForm = (where: { locationId: number | string } | { location: string }) => ({
  profileId: pid,
  status: "sealed",
  initialWeightG: "1000",
  ...where,
});
const spoolIds = () =>
  getDb()
    .select({ id: schema.spools.id })
    .from(schema.spools)
    .all()
    .map((s) => s.id);
const spool = (locationId: number | null, location: string | null = null, isDemo = false) =>
  addSpool(pid, { ...noSpool, location, locationId }, { isDemo }).id;

describe("pickerPlaces", () => {
  it("is the tree in order with the path and the spool counts of every place", () => {
    const room = place("Room", null, "room");
    const rack = place("Rack", room, "rack");
    spool(rack);
    expect(pickerPlaces()).toEqual([
      { id: room, parentId: null, name: "Room", kind: "room", path: "Room", spoolsDirect: 0, spoolsTotal: 1 },
      { id: rack, parentId: room, name: "Rack", kind: "rack", path: "Room / Rack", spoolsDirect: 1, spoolsTotal: 1 },
    ]);
  });
});

describe("lastUsedLocationId", () => {
  it("is null while no spool of the user went to a place", () => {
    const a = place("A");
    spool(null, "somewhere");
    spool(a, null, true);
    expect(lastUsedLocationId()).toBeNull();
  });

  it("is the destination of the newest move, a move out of every place and demo spools left out", () => {
    const [a, b, c] = [place("A"), place("B"), place("C")];
    const first = spool(a);
    spool(b);
    expect(lastUsedLocationId()).toBe(b);
    updateSpool(first, { ...noSpool, location: null, locationId: c });
    expect(lastUsedLocationId()).toBe(c);
    updateSpool(first, { ...noSpool, location: null });
    expect(lastUsedLocationId()).toBe(c);
    spool(a, null, true);
    expect(lastUsedLocationId()).toBe(c);
  });

  it("goes by the time of the move, not by the order of the rows", () => {
    const [a, b] = [place("A"), place("B")];
    const first = spool(a);
    spool(b);
    getDb().update(schema.spoolMoves).set({ at: "2999-01-01T00:00:00.000Z" }).where(eq(schema.spoolMoves.spoolId, first)).run();
    expect(lastUsedLocationId()).toBe(a);
  });

  it("does not name a deleted spool's place", () => {
    const a = place("A");
    deleteSpool(spool(a));
    expect(lastUsedLocationId()).toBeNull();
  });
});

describe("the spool form actions with the picker's fields", () => {
  it("adds a spool to the picked place and records one move", async () => {
    const box = place("Box", place("Room"));
    expect(await redirectOf(addSpoolAction(form(spoolForm({ locationId: box }))))).toContain(t("spool.added"));
    const [id] = spoolIds();
    expect(whereIs(id)).toEqual({ locationId: box, location: "Room / Box" });
    expect(movesOf(id)).toHaveLength(1);
  });

  it("links a text that was unlinked when its place is picked, though the text is the same", async () => {
    const id = spool(null, "Room / Box");
    const box = place("Box", place("Room"));
    await redirectOf(updateSpoolAction(form({ ...spoolForm({ locationId: box }), spoolId: id })));
    expect(whereIs(id)).toEqual({ locationId: box, location: "Room / Box" });
  });

  it("keeps an unlinked text, and a linked place, when the form is saved unchanged: no history row", async () => {
    const box = place("Box");
    const loose = spool(null, "Shelf by the door");
    const linked = spool(box);
    const before = [movesOf(loose).length, movesOf(linked).length];
    await redirectOf(updateSpoolAction(form({ ...spoolForm({ location: "Shelf by the door" }), spoolId: loose })));
    await redirectOf(updateSpoolAction(form({ ...spoolForm({ locationId: box }), spoolId: linked })));
    expect(whereIs(loose)).toEqual({ locationId: null, location: "Shelf by the door" });
    expect(whereIs(linked)).toEqual({ locationId: box, location: "Box" });
    expect([movesOf(loose).length, movesOf(linked).length]).toEqual(before);
  });

  it("'no place' takes a linked spool out of its place", async () => {
    const id = spool(place("Box"));
    await redirectOf(updateSpoolAction(form({ ...spoolForm({ location: "" }), spoolId: id })));
    expect(whereIs(id)).toEqual({ locationId: null, location: null });
  });

  it("refuses a place that is gone or an id that is none, and writes nothing", async () => {
    const id = spool(null, "Old");
    for (const [locationId, message] of [
      [999, t("location.error.notFound")],
      ["zero", t("error.invalidId")],
      ["-1", t("error.invalidId")],
    ] as const) {
      const to = await redirectOf(updateSpoolAction(form({ ...spoolForm({ locationId }), notes: "changed", spoolId: id })));
      expect(to).toContain(`err=${message}`);
      expect(await redirectOf(addSpoolAction(form(spoolForm({ locationId }))))).toContain(`err=${message}`);
    }
    expect(spoolIds()).toEqual([id]);
    expect(whereIs(id)).toEqual({ locationId: null, location: "Old" });
    expect(getDb().select().from(schema.spools).all()[0].notes).toBeNull();
  });
});

const purchaseForm = (where: Record<string, string | number>, quantity = "2", id = "") => ({
  purchasedAt: "2026-12-01",
  seller: "Acme",
  items: JSON.stringify([{ id, profileId: String(pid), variant: "", quantity, unitPrice: "", shippingShare: "", discountShare: "" }]),
  ...where,
});

describe("the purchase form actions with the picker's fields", () => {
  it("puts every new spool in the picked place", async () => {
    const box = place("Box");
    await redirectOf(createPurchaseAction({ errors: [] }, form(purchaseForm({ locationId: box }))));
    expect(spoolIds().map((id) => whereIs(id))).toEqual([
      { locationId: box, location: "Box" },
      { locationId: box, location: "Box" },
    ]);
  });

  it("writes nothing for a place that is gone", async () => {
    const state = await createPurchaseAction({ errors: [] }, form(purchaseForm({ locationId: 999 })));
    expect(state.errors).toEqual([t("location.error.notFound")]);
    expect(spoolIds()).toEqual([]);
    expect(getDb().select().from(schema.purchases).all()).toEqual([]);
  });

  it("carries the picked place of an edit through the summary to the spools it adds, and leaves the old ones", async () => {
    const box = place("Box");
    const made = createPurchase({
      purchasedAt: "2026-12-01",
      seller: "Acme",
      sourceKind: "manual",
      sourceReference: null,
      currency: "HUF",
      orderReference: null,
      shippingTotal: null,
      discountTotal: null,
      orderTotal: null,
      notes: null,
      receivedAt: null,
      location: "Old",
      items: [{ profileId: pid, variant: "", quantity: 1, unitPrice: null, shippingShare: null, discountShare: null }],
    });
    const fd = form({ ...purchaseForm({ locationId: box }, "2", String(made.purchaseItemIds[0])), id: made.purchaseId });
    const preview = await previewPurchaseUpdateAction({ errors: [] }, fd);
    expect(preview.errors).toEqual([]);
    await redirectOf(
      applyPurchaseUpdateAction(
        { errors: [] },
        form({ id: made.purchaseId, input: preview.review!.input, fingerprint: preview.review!.plan.fingerprint }),
      ),
    );
    const [old, added] = spoolIds();
    expect(whereIs(old)).toEqual({ locationId: null, location: "Old" });
    expect(whereIs(added)).toEqual({ locationId: box, location: "Box" });
  });
});

describe("the pages with and without a tree", () => {
  const filamentPage = async () =>
    renderPage(await FilamentPage({ params: Promise.resolve({ id: String(pid) }), searchParams: Promise.resolve({}) }));
  const newPurchase = async () => renderPage(await NewPurchasePage());

  it("with no place both keep the text field", async () => {
    spool(null, "Old box");
    for (const page of [await filamentPage(), await newPurchase()]) {
      expect(page).toContain('name="location"');
      expect(page).not.toContain('name="locationId"');
      expect(page).not.toContain("aria-expanded");
    }
    expect(await newPurchase()).toContain('id="sug-location"');
  });

  it("with places the spool forms show where each spool is", async () => {
    const box = place("Box", place("Room"));
    spool(box);
    spool(null, "Old box");
    const page = await filamentPage();
    expect(page).toContain(`name="locationId" value="${box}"`);
    expect(page).toContain('name="location" value="Old box"');
    // the client components are drawn without the layout's provider here: they speak the default language
    expect(page).toContain(tFor("hu")("picker.unlinked"));
    // the form for a new spool starts with no place
    expect(page).toContain('name="location" value=""');
    expect(page).not.toContain('id="sug-location"');
  });

  it("the new purchase page starts with the place used last", async () => {
    const box = place("Box");
    spool(box);
    const page = await newPurchase();
    expect(page).toContain(`name="locationId" value="${box}"`);
    expect(page).toContain(tFor("hu")("picker.lastUsed"));
  });
});
