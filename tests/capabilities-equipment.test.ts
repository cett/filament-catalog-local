import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  clearDryerAction,
  clearPrinterAction,
  getEquipmentAction,
  resetDryingThresholdsAction,
  saveDryerAction,
  saveDryingThresholdsAction,
  savePrinterAction,
} from "@/app/equipment-actions";
import { getDryingThresholds } from "@/server/drying-settings";
import { getEquipment } from "@/server/equipment";
import { execute } from "@/server/capabilities/execute";
import { equipmentCapabilities } from "@/server/capabilities/equipment";
import type { CapabilityContext } from "@/server/capabilities/types";
import { setSetting } from "@/server/settings";

// PARITY of the equipment capabilities with the equipment form actions: the same profile through the action (FormData, the text of
// each field) and through the capability (typed values), and the same refusal. The printer and the dryer are single active rows, so
// each case saves the action's values, reads the row back, saves the capability's values and compares the two rows.

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));

beforeAll(() => setSetting("language", "en"));

const ctx: CapabilityContext = { source: "mcp", actor: "agent-a" };
const cap = (name: string) => equipmentCapabilities.find((c) => c.name === name)!;
const call = (name: string, input: unknown) => execute(cap(name), input, ctx);
const NO_STATE = { ok: false, errors: [] } as never;
const form = (o: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(o)) fd.append(k, v);
  return fd;
};
// A bad value of a save is a ZodError: the capability says "not valid" and carries the field message in its details.
const firstFieldMessage = (e: { message: string; details?: unknown }) => (e.details as { message: string }[])[0].message;
const failure = (r: Awaited<ReturnType<typeof call>>) => {
  expect(r.ok).toBe(false);
  return (r as { ok: false; error: { code: string; message: string } }).error;
};

const PRINTER_FORM = {
  name: "Test Printer",
  maxNozzleC: "300",
  maxBedC: "100",
  enclosed: "yes",
  heatedChamber: "no",
  maxChamberC: "",
  heatedToolheads: "1",
  hardenedNozzle: "no",
  buildVolume: "220 x 220 x 250",
};
const PRINTER_CAP = {
  name: "Test Printer",
  max_nozzle_c: 300,
  max_bed_c: 100,
  enclosed: true,
  heated_chamber: false,
  max_chamber_c: null,
  heated_toolheads: 1,
  hardened_nozzle: false,
  build_volume: "220 x 220 x 250",
};

const DRYER_FORM = { name: "Test Dryer", minC: "45", maxC: "70", zones: "1", capacitySpools: "2", powerW: "120" };
const DRYER_CAP = { name: "Test Dryer", min_c: 45, max_c: 70, zones: 1, capacity_spools: 2, power_w: 120 };

describe("equipment_printer_save", () => {
  it("stores the same printer profile as the form action, from the same values", async () => {
    const a = await savePrinterAction(NO_STATE, form(PRINTER_FORM));
    expect(a.ok).toBe(true);
    const fromAction = getEquipment().printer;

    const c = await call("equipment_printer_save", PRINTER_CAP);
    expect(c.ok).toBe(true);
    expect(getEquipment().printer).toEqual(fromAction);
    expect(fromAction?.maxNozzleC).toBe(300);
    expect(fromAction?.enclosed).toBe(true);
    expect(fromAction?.heatedChamber).toBe(false);
  });

  it("refuses an out-of-range value with the form's message, and keeps the stored printer", async () => {
    const before = getEquipment().printer;
    const a = await savePrinterAction(NO_STATE, form({ ...PRINTER_FORM, maxNozzleC: "9000" }));
    expect(a.ok).toBe(false);
    const c = failure(await call("equipment_printer_save", { ...PRINTER_CAP, max_nozzle_c: 9000 }));
    expect(c.code).toBe("invalid_input");
    expect(a.errors[0]).toBe(firstFieldMessage(c));
    expect(getEquipment().printer).toEqual(before);
  });

  it("clears the printer only after the confirm, as the form action does", async () => {
    const asked = failure(await call("equipment_printer_clear", {}));
    expect(asked.code).toBe("confirm_required");
    expect(getEquipment().printer).not.toBeNull();

    await clearPrinterAction();
    expect(getEquipment().printer).toBeNull();

    await savePrinterAction(NO_STATE, form(PRINTER_FORM));
    const done = await call("equipment_printer_clear", { confirm: true });
    expect(done.ok).toBe(true);
    expect(getEquipment().printer).toBeNull();
  });
});

describe("equipment_dryer_save", () => {
  it("stores the same dryer profile as the form action, from the same values", async () => {
    const a = await saveDryerAction(NO_STATE, form(DRYER_FORM));
    expect(a.ok).toBe(true);
    const fromAction = getEquipment().dryer;

    const c = await call("equipment_dryer_save", DRYER_CAP);
    expect(c.ok).toBe(true);
    expect(getEquipment().dryer).toEqual(fromAction);
    expect(fromAction?.powerW).toBe(120);
  });

  it("refuses a range with the minimum above the maximum, with the same message", async () => {
    const a = await saveDryerAction(NO_STATE, form({ ...DRYER_FORM, minC: "90", maxC: "60" }));
    expect(a.ok).toBe(false);
    const c = failure(await call("equipment_dryer_save", { ...DRYER_CAP, min_c: 90, max_c: 60 }));
    expect(a.errors[0]).toBe(firstFieldMessage(c));
  });

  it("clears the dryer only after the confirm", async () => {
    expect(failure(await call("equipment_dryer_clear", {})).code).toBe("confirm_required");
    expect(getEquipment().dryer).not.toBeNull();
    await clearDryerAction();
    expect(getEquipment().dryer).toBeNull();
  });
});

describe("drying thresholds", () => {
  const LEVELS = { low: "25", medium: "35", high: "45", very_high: "55" };
  it("saves the thresholds as the form action does, and resets them after the confirm", async () => {
    const a = await saveDryingThresholdsAction(NO_STATE, form(LEVELS));
    expect(a.ok).toBe(true);
    const fromAction = getDryingThresholds();

    const c = await call("equipment_drying_thresholds_save", { low: 25, medium: "35", high: 45, very_high: "55" });
    expect(c.ok).toBe(true);
    expect(getDryingThresholds()).toEqual(fromAction);

    expect(failure(await call("equipment_drying_thresholds_reset", {})).code).toBe("confirm_required");
    await resetDryingThresholdsAction();
    const reset = getDryingThresholds();
    const done = await call("equipment_drying_thresholds_reset", { confirm: true });
    expect(done.ok).toBe(true);
    expect(getDryingThresholds()).toEqual(reset);
  });

  it("refuses an invalid level with the form's message, and stores nothing", async () => {
    const before = getDryingThresholds();
    const a = await saveDryingThresholdsAction(NO_STATE, form({ ...LEVELS, low: "abc" }));
    expect(a.ok).toBe(false);
    const c = failure(await call("equipment_drying_thresholds_save", { ...LEVELS, low: "abc" }));
    expect(a.errors[0]).toBe(firstFieldMessage(c));
    expect(getDryingThresholds()).toEqual(before);
  });
});

describe("equipment_get", () => {
  it("reads the same equipment as the read action, and writes nothing", async () => {
    const r = await call("equipment_get", {});
    expect(r.ok).toBe(true);
    const before = getEquipment();
    expect((r as { ok: true; value: unknown }).value).toEqual(await getEquipmentAction());
    expect(getEquipment()).toEqual(before);
  });
});
