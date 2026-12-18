import { z } from "zod";
import { clearDryingThresholds, saveDryingThresholds } from "../drying-settings";
import { clearDryer, clearPrinter, getEquipment, saveDryer, savePrinter } from "../equipment";
import { defineCapability } from "./types";

// The equipment profiles: the printer and the dryer of the owner, and the drying thresholds (the level of each hygroscopic class).
// A save writes the whole profile, as the form does: a field that is left out is empty. Each value is checked by the same functions
// the equipment page uses, so a refused value stores nothing.

const num = z.number().nullish();
const yesNo = z.boolean().nullish().describe("true or false; omitted or null: unknown");

export const equipmentCapabilities = [
  defineCapability({
    name: "equipment_get",
    description: "Read the printer, the dryer and the drying thresholds of the owner. Writes nothing.",
    kind: "read",
    actions: ["getEquipmentAction"],
    input: z.object({}),
    run: () => getEquipment(),
  }),
  defineCapability({
    name: "equipment_printer_save",
    description: "Save the printer profile: the name, the temperature limits, the enclosure, the heated chamber and the nozzle.",
    kind: "write",
    actions: ["savePrinterAction"],
    input: z.object({
      name: z.string().nullish(),
      max_nozzle_c: num.describe("degrees Celsius, 150 to 600"),
      max_bed_c: num.describe("degrees Celsius, 0 to 250"),
      enclosed: yesNo,
      heated_chamber: yesNo,
      max_chamber_c: num.describe("degrees Celsius, 30 to 300; needs a heated chamber"),
      heated_toolheads: z.number().int().nullish().describe("1 to 16"),
      hardened_nozzle: yesNo,
      build_volume: z.string().nullish().describe("e.g. 220 x 220 x 250 mm"),
    }),
    run: (a) =>
      savePrinter({
        name: a.name ?? null,
        maxNozzleC: a.max_nozzle_c ?? null,
        maxBedC: a.max_bed_c ?? null,
        enclosed: a.enclosed ?? null,
        heatedChamber: a.heated_chamber ?? null,
        maxChamberC: a.max_chamber_c ?? null,
        heatedToolheads: a.heated_toolheads ?? null,
        hardenedNozzle: a.hardened_nozzle ?? null,
        buildVolume: a.build_volume ?? null,
      }),
  }),
  defineCapability({
    name: "equipment_printer_clear",
    description: "Remove the printer profile. The other profiles and the stock are not touched.",
    kind: "destructive",
    actions: ["clearPrinterAction"],
    input: z.object({}),
    confirmText: () => "Removes the printer profile.",
    run: () => clearPrinter(),
  }),
  defineCapability({
    name: "equipment_dryer_save",
    description: "Save the dryer profile: the temperature range, the zones, the capacity and the power.",
    kind: "write",
    actions: ["saveDryerAction"],
    input: z.object({
      name: z.string().nullish(),
      min_c: num.describe("degrees Celsius, 20 to 150"),
      max_c: num.describe("degrees Celsius, 20 to 200; not below min_c"),
      zones: z.number().int().nullish().describe("1 to 8"),
      capacity_spools: z.number().int().nullish().describe("1 to 16"),
      power_w: num.describe("watts, 1 to 5000"),
    }),
    run: (a) =>
      saveDryer({
        name: a.name ?? null,
        minC: a.min_c ?? null,
        maxC: a.max_c ?? null,
        zones: a.zones ?? null,
        capacitySpools: a.capacity_spools ?? null,
        powerW: a.power_w ?? null,
      }),
  }),
  defineCapability({
    name: "equipment_dryer_clear",
    description: "Remove the dryer profile. The other profiles and the stock are not touched.",
    kind: "destructive",
    actions: ["clearDryerAction"],
    input: z.object({}),
    confirmText: () => "Removes the dryer profile.",
    run: () => clearDryer(),
  }),
  defineCapability({
    name: "equipment_drying_thresholds_save",
    description: "Save the four drying thresholds, one per hygroscopic level. One invalid value refuses the whole save.",
    kind: "write",
    actions: ["saveDryingThresholdsAction"],
    input: z.object({
      low: z.union([z.string(), z.number()]),
      medium: z.union([z.string(), z.number()]),
      high: z.union([z.string(), z.number()]),
      very_high: z.union([z.string(), z.number()]),
    }),
    run: (a) =>
      saveDryingThresholds({
        low: String(a.low),
        medium: String(a.medium),
        high: String(a.high),
        very_high: String(a.very_high),
      }),
  }),
  defineCapability({
    name: "equipment_drying_thresholds_reset",
    description: "Reset the four drying thresholds to their defaults. The values the owner set are lost.",
    kind: "destructive",
    actions: ["resetDryingThresholdsAction"],
    input: z.object({}),
    confirmText: () => "Resets the drying thresholds to their defaults; the values you set are lost.",
    run: () => clearDryingThresholds(),
  }),
];
