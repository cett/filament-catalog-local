// Gap pin of the OUTPUT side of src/server/export.ts, added before the file is split. The cells of export-output-pin.test.ts
// (fixture: export-fixture.ts) hold a print profile whose `notes` is null and purchase items whose `discountShare` is null, so
// a mutant that drops `print_profiles[].notes` or `items[].discount_share` from the exported document survived. This file closes
// those holes (a spool with a storage method is the third: `spools[].storage_method`) with a NEW cell and a NEW golden file; the existing fixture and goldens are untouched.
//
// Written once on the code BEFORE the split, with `UPDATE_GOLDEN=1 npx vitest run tests/golden/export-gap-pin.test.ts`, and never
// edited or regenerated. Same mechanics as export-output-pin.test.ts: fixed clock, TZ UTC, SQL default timestamps masked.
import { afterAll, beforeAll, describe, it, vi } from "vitest";
import { exportJson } from "@/server/export";
import { createProfile, savePrintProfile } from "@/server/profiles";
import { addSpool, createPurchase } from "@/server/stock";
import { profile } from "../helpers";
import { FIXED_CLOCK, maskRow, pinJson } from "./db-dump";

process.env.TZ = "UTC";
const GOLDEN_DIR = import.meta.dirname;

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(FIXED_CLOCK));
});
afterAll(() => vi.useRealTimers());

describe("export output: the fields the main fixture leaves null", () => {
  it("a print profile with notes, a purchase item with both shares, a spool with a storage method", () => {
    const id = createProfile(profile({ manufacturer: "GapCo", brand: "GapBrand", productName: "Gap PLA" }));
    savePrintProfile(id, {
      name: "Noted",
      slicer: "SlicerX",
      printer: "PrinterY",
      nozzleDiameterMm: 0.4,
      nozzleMaterial: "Steel",
      version: "v2",
      settings: { nozzle_temp_c: 210 },
      origin: "own",
      notes: "tuned for gloss, second pass",
    });
    createPurchase({
      purchasedAt: "2026-03-01",
      seller: "Gap Shop",
      items: [{ profileId: id, variant: null, quantity: 1, unitPrice: 12, shippingShare: 1.25, discountShare: 0.75 }],
    } as Parameters<typeof createPurchase>[0]);
    addSpool(id, { initialWeightG: 1000, remainingG: 500, storageMethod: "dry box with silica gel" } as Parameters<typeof addSpool>[1]);
    const doc = exportJson();
    pinJson(GOLDEN_DIR, "export-json-gap", {
      ...doc,
      profiles: doc.profiles.map((p) => ({ ...p, ...maskRow({ created_at: p.created_at, updated_at: p.updated_at }) })),
    });
  });
});
