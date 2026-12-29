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
import { getEquipment, listDryers } from "@/server/equipment";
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

// A save is partial: a field left out keeps its stored value, only an explicit null empties a nullable field, and a blank string is
// refused. The form still sends every field, so a blank field there still clears it (the form path is unchanged).
describe("partial saves: a missing field keeps the stored value", () => {
  const ALL_NULL_PRINTER = {
    name: null,
    max_nozzle_c: null,
    max_bed_c: null,
    enclosed: null,
    heated_chamber: null,
    max_chamber_c: null,
    heated_toolheads: null,
    hardened_nozzle: null,
    build_volume: null,
  };
  const ALL_NULL_DRYER = { name: null, min_c: null, max_c: null, zones: null, capacity_spools: null, power_w: null };

  it("printer: a missing field keeps its value, an explicit null empties a nullable field", async () => {
    await call("equipment_printer_save", PRINTER_CAP);
    const full = getEquipment().printer!;

    const part = await call("equipment_printer_save", { max_nozzle_c: 250 });
    expect(part.ok).toBe(true);
    const after = getEquipment().printer!;
    expect(after.maxNozzleC).toBe(250);
    expect(after.name).toBe(full.name);
    expect(after.buildVolume).toBe(full.buildVolume);
    expect(after.maxBedC).toBe(full.maxBedC);

    const nulled = await call("equipment_printer_save", { build_volume: null });
    expect(nulled.ok).toBe(true);
    expect(getEquipment().printer!.buildVolume).toBeNull();
    expect(getEquipment().printer!.name).toBe(full.name);
  });

  it("printer: an empty or blank string is refused, and stores nothing", async () => {
    await call("equipment_printer_save", PRINTER_CAP);
    const before = getEquipment().printer;
    expect(failure(await call("equipment_printer_save", { name: "" })).code).toBe("invalid_input");
    expect(failure(await call("equipment_printer_save", { build_volume: "   " })).code).toBe("invalid_input");
    expect(getEquipment().printer).toEqual(before);
  });

  it("printer: a write that would leave every field empty is refused, and the profile stays", async () => {
    await call("equipment_printer_save", PRINTER_CAP);
    const before = getEquipment().printer;
    expect(failure(await call("equipment_printer_save", ALL_NULL_PRINTER)).code).toBe("invalid_input");
    expect(getEquipment().printer).toEqual(before);
  });

  it("printer: the form still clears a blank field, since it always sends every field", async () => {
    await savePrinterAction(NO_STATE, form(PRINTER_FORM));
    const r = await savePrinterAction(NO_STATE, form({ ...PRINTER_FORM, buildVolume: "" }));
    expect(r.ok).toBe(true);
    expect(getEquipment().printer!.buildVolume).toBeNull();
    expect(getEquipment().printer!.name).toBe(PRINTER_FORM.name);
  });

  it("dryer: a missing field keeps its value, an explicit null empties a nullable field, a blank name is refused", async () => {
    await call("equipment_dryer_save", DRYER_CAP);
    const full = getEquipment().dryer!;

    expect((await call("equipment_dryer_save", { power_w: 200 })).ok).toBe(true);
    const after = getEquipment().dryer!;
    expect(after.powerW).toBe(200);
    expect(after.minC).toBe(full.minC);
    expect(after.name).toBe(full.name);

    expect((await call("equipment_dryer_save", { zones: null })).ok).toBe(true);
    expect(getEquipment().dryer!.zones).toBeNull();

    const before = getEquipment().dryer;
    expect(failure(await call("equipment_dryer_save", { name: "" })).code).toBe("invalid_input");
    expect(getEquipment().dryer).toEqual(before);
  });

  it("dryer: a write that would leave every field empty is refused, and the profile stays", async () => {
    await call("equipment_dryer_save", DRYER_CAP);
    const before = getEquipment().dryer;
    expect(failure(await call("equipment_dryer_save", ALL_NULL_DRYER)).code).toBe("invalid_input");
    expect(getEquipment().dryer).toEqual(before);
  });

  describe("drying thresholds: each one is required and must not be blank", () => {
    const LEVELS = { low: "25", medium: "35", high: "45", very_high: "55" };
    const KEYS = ["low", "medium", "high", "very_high"] as const;

    it.each(KEYS)("a blank %s threshold is refused, for an empty and a blank text, and nothing is stored", async (level) => {
      await saveDryingThresholdsAction(NO_STATE, form(LEVELS));
      const before = getDryingThresholds();
      for (const blank of ["", "   "]) {
        const r = failure(await call("equipment_drying_thresholds_save", { ...LEVELS, [level]: blank }));
        expect(r.code).toBe("invalid_input");
      }
      expect(getDryingThresholds()).toEqual(before);
    });

    it.each(KEYS)("a missing %s threshold is refused, and nothing is stored", async (level) => {
      const before = getDryingThresholds();
      const input: Record<string, string> = { ...LEVELS };
      delete input[level];
      expect(failure(await call("equipment_drying_thresholds_save", input)).code).toBe("invalid_input");
      expect(getDryingThresholds()).toEqual(before);
    });
  });
});

describe("equipment_get", () => {
  it("reads the same equipment as the read action, and writes nothing", async () => {
    const r = await call("equipment_get", {});
    expect(r.ok).toBe(true);
    const before = getEquipment();
    expect((r as { ok: true; value: unknown }).value).toEqual({ ...(await getEquipmentAction()), dryers: listDryers() });
    expect(getEquipment()).toEqual(before);
  });
});
