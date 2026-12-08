// Reference slice: see docs/reference-slice.md

import { describe, expect, it, vi } from "vitest";
import { clearPrinterAction, getEquipmentAction, savePrinterAction, saveDryerAction } from "@/app/equipment-actions";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
// the error path reads the locale from the request cookies; no request here, so an empty cookie store
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));

const EMPTY = { ok: false, errors: [] as string[] };

function form(values: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.append(k, v);
  return fd;
}

describe("equipment server actions: the printer and the dryer profile forms", () => {
  it("saves a printer from the form and reads it back as the current equipment", async () => {
    const r = await savePrinterAction(EMPTY, form({ name: "Test printer", maxNozzleC: "300", maxBedC: "100" }));
    expect(r).toEqual({ ok: true, errors: [] });
    const eq = await getEquipmentAction();
    expect(eq.printer).toMatchObject({ name: "Test printer", maxNozzleC: 300, maxBedC: 100 });
    expect(eq.dryer).toBeNull();
  });

  it("returns the errors and the submitted values for an out-of-range printer, and keeps the saved one", async () => {
    const r = await savePrinterAction(EMPTY, form({ name: "Too hot", maxNozzleC: "9999", maxBedC: "100" }));
    expect(r.ok).toBe(false);
    expect(r.errors.length).toBeGreaterThan(0);
    expect(r.values?.maxNozzleC).toBe("9999");
    expect((await getEquipmentAction()).printer?.name).toBe("Test printer");
  });

  it("saves a dryer, and clearing the printer leaves the dryer in place", async () => {
    const r = await saveDryerAction(EMPTY, form({ name: "Test dryer", minC: "40", maxC: "65" }));
    expect(r.ok).toBe(true);
    await clearPrinterAction();
    const eq = await getEquipmentAction();
    expect(eq.printer).toBeNull();
    expect(eq.dryer).toMatchObject({ name: "Test dryer", minC: 40, maxC: 65 });
  });
});
