import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { getDb, schema } from "@/db/client";
import {
  addSourceAction,
  addSpoolAction,
  addSpoolEventAction,
  createPurchaseAction,
  deleteDocumentAction,
  deletePrintProfileAction,
  deleteSpoolAction,
  importFileAction,
  loadDemoAction,
  removeDemoAction,
  savePrintProfileAction,
  updateSpoolAction,
  uploadAction,
  deletePurchaseAction,
} from "@/app/actions";
import { createProfile } from "@/server/profiles";
import { createPurchase } from "@/server/stock";
import { profile } from "./helpers";

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));

async function redirectOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    const m = /^REDIRECT:(.*)$/.exec((e as Error).message);
    if (m) return m[1];
    throw e;
  }
  throw new Error("expected a redirect");
}

function form(values: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.append(k, v);
  return fd;
}

const spoolForm = (profileId: number, extra: Record<string, string> = {}) => ({
  profileId: String(profileId),
  status: "sealed",
  initialWeightG: "1000",
  remainingG: "",
  remainingOrigin: "",
  receivedAt: "",
  openedAt: "",
  location: "Shelf 1",
  storageMethod: "box",
  moistureState: "",
  notes: "",
  ...extra,
});

describe("source and print profile forms", () => {
  it("adds a source to the profile and refuses a source whose address is not http, with the message", async () => {
    const pid = createProfile(profile());
    const ok = await redirectOf(
      addSourceAction(
        form({
          profileId: String(pid),
          url: "https://example.org/sheet",
          title: "Sheet",
          sourceType: "manufacturer",
          fields: "nozzleTempMinC, bedTempMinC",
        }),
      ),
    );
    expect(ok).toContain(`/filaments/${pid}?ok=`);
    const stored = getDb().select().from(schema.sources).where(eq(schema.sources.profileId, pid)).all();
    expect(stored.map((s) => s.title)).toEqual(["Sheet"]);
    expect(stored[0].fields).toEqual(["nozzleTempMinC", "bedTempMinC"]);

    const bad = await redirectOf(
      addSourceAction(form({ profileId: String(pid), url: "ftp://example.org", title: "Bad", sourceType: "own" })),
    );
    expect(bad).toContain("err=");
    expect(getDb().select().from(schema.sources).where(eq(schema.sources.profileId, pid)).all()).toHaveLength(1);
  });

  it("saves a print profile and deletes it again", async () => {
    const pid = createProfile(profile());
    await redirectOf(
      savePrintProfileAction(form({ profileId: String(pid), name: "Fine", nozzleDiameterMm: "0.4", settings: "layer: 0.2" })),
    );
    const pp = getDb().select().from(schema.printProfiles).where(eq(schema.printProfiles.profileId, pid)).all();
    expect(pp.map((p) => p.name)).toEqual(["Fine"]);
    expect(pp[0].settings).toEqual({ layer: 0.2 });
    await redirectOf(deletePrintProfileAction(form({ profileId: String(pid), printProfileId: String(pp[0].id) })));
    expect(getDb().select().from(schema.printProfiles).where(eq(schema.printProfiles.profileId, pid)).all()).toHaveLength(0);
  });
});

describe("spool forms", () => {
  it("adds, updates and deletes a spool, each back to its section", async () => {
    const pid = createProfile(profile());
    const added = await redirectOf(addSpoolAction(form(spoolForm(pid))));
    expect(added).toContain("#keszlet");
    const [spool] = getDb().select().from(schema.spools).where(eq(schema.spools.profileId, pid)).all();
    expect(spool.location).toBe("Shelf 1");

    await redirectOf(updateSpoolAction(form({ ...spoolForm(pid, { location: "Shelf 9" }), spoolId: String(spool.id) })));
    expect(getDb().select().from(schema.spools).where(eq(schema.spools.id, spool.id)).get()?.location).toBe("Shelf 9");

    await redirectOf(deleteSpoolAction(form({ profileId: String(pid), spoolId: String(spool.id) })));
    expect(getDb().select().from(schema.spools).where(eq(schema.spools.id, spool.id)).get()).toBeUndefined();
  });

  it("returns a spool event to the catalog only for a catalog path, and to the spool section otherwise", async () => {
    const pid = createProfile(profile());
    await redirectOf(addSpoolAction(form(spoolForm(pid))));
    const [spool] = getDb().select().from(schema.spools).where(eq(schema.spools.profileId, pid)).all();
    const base = { profileId: String(pid), spoolId: String(spool.id), type: "print_use", usedG: "50", at: "2026-05-01" };
    const toCatalog = await redirectOf(addSpoolEventAction(form({ ...base, returnTo: "/catalog?q=pla" })));
    expect(toCatalog.startsWith("/catalog?q=pla&")).toBe(true);
    const offSite = await redirectOf(addSpoolEventAction(form({ ...base, returnTo: "https://evil.example/catalog" })));
    expect(offSite.startsWith(`/filaments/${pid}?`)).toBe(true);
    expect(offSite).toContain("#keszlet");
  });
});

describe("purchase form", () => {
  it("creates a purchase from the items and redirects with the success message", async () => {
    const pid = createProfile(profile());
    const to = await redirectOf(
      createPurchaseAction(
        { errors: [] },
        form({
          purchasedAt: "2026-05-02",
          seller: "Shop",
          currency: "HUF",
          location: "Shelf 2",
          items: JSON.stringify([{ profileId: pid, variant: "", quantity: "2", unitPrice: "5000", shippingShare: "", discountShare: "" }]),
        }),
      ),
    );
    expect(to.startsWith("/purchases?ok=")).toBe(true);
    expect(getDb().select().from(schema.purchases).where(eq(schema.purchases.seller, "Shop")).all()).toHaveLength(1);
  });

  it("returns the errors, and the submitted values, for items that are not a list of profiles", async () => {
    const state = await createPurchaseAction({ errors: [] }, form({ seller: "Shop", items: "not json" }));
    expect(state.errors.length).toBeGreaterThan(0);
    expect(state.values?.seller).toBe("Shop");
  });

  it("deletes a purchase by id and redirects to the purchases list", async () => {
    const pid = createProfile(profile());
    const bought = createPurchase({
      purchasedAt: "2026-04-01",
      seller: "Shop",
      orderReference: null,
      currency: "HUF",
      shippingTotal: null,
      discountTotal: null,
      orderTotal: null,
      sourceKind: "manual",
      sourceReference: null,
      notes: null,
      receivedAt: null,
      location: null,
      items: [{ profileId: pid, variant: null, quantity: 1, unitPrice: 1000, shippingShare: 0, discountShare: 0 }],
    });
    const to = await redirectOf(deletePurchaseAction(form({ id: String(bought.purchaseId) })));
    expect(to.startsWith("/purchases?ok=")).toBe(true);
    expect(getDb().select().from(schema.purchases).where(eq(schema.purchases.id, bought.purchaseId)).all()).toHaveLength(0);
  });

  it("a purchase that is not there is an error flash, not a success, and writes no log line", async () => {
    const logged = () => getDb().select().from(schema.auditEvents).all().length;
    const before = logged();
    const to = await redirectOf(deletePurchaseAction(form({ id: "999999" })));
    expect(to.startsWith("/purchases?err=")).toBe(true);
    expect(logged()).toBe(before);
  });
});

describe("document forms", () => {
  it("answers a missing file with an error, and stores a PDF with the success message", async () => {
    const pid = createProfile(profile());
    const none = await redirectOf(uploadAction(form({ profileId: String(pid), kind: "tds" })));
    expect(none).toContain("err=");
    const fd = form({ profileId: String(pid), kind: "tds" });
    fd.append("file", new File([new Uint8Array([...Buffer.from("%PDF-1.7\n")])], "sheet.pdf"));
    const ok = await redirectOf(uploadAction(fd));
    expect(ok).toContain("ok=");
    expect(ok).toContain("#dokumentumok");
    const [doc] = getDb().select().from(schema.documents).where(eq(schema.documents.profileId, pid)).all();
    await redirectOf(deleteDocumentAction(form({ profileId: String(pid), documentId: String(doc.id) })));
    expect(getDb().select().from(schema.documents).where(eq(schema.documents.profileId, pid)).all()).toHaveLength(0);
  });
});

describe("import, demo data", () => {
  it("refuses an import with no file, and an unreadable file", async () => {
    expect(await redirectOf(importFileAction(form({})))).toContain("err=");
    const fd = form({});
    fd.append("file", new File(["{ not json"], "export.json"));
    expect(await redirectOf(importFileAction(fd))).toContain("err=");
  });

  it("loads the demo data into the catalog and removes it again", async () => {
    const loaded = await redirectOf(loadDemoAction());
    expect(loaded.startsWith("/catalog?")).toBe(true);
    const demo = getDb().select().from(schema.materialProfiles).where(eq(schema.materialProfiles.isDemo, true)).all();
    expect(demo.length).toBeGreaterThan(0);
    const removed = await redirectOf(removeDemoAction());
    expect(removed.startsWith("/data?")).toBe(true);
    expect(getDb().select().from(schema.materialProfiles).where(eq(schema.materialProfiles.isDemo, true)).all()).toHaveLength(0);
  });
});
