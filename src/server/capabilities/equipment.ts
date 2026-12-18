import { z } from "zod";
import { clearDryingThresholds, saveDryingThresholds } from "../drying-settings";
import { clearDryer, clearPrinter, getEquipment, patchDryer, patchPrinter } from "../equipment";
import { defineCapability } from "./types";

// The equipment profiles: the printer and the dryer of the owner, and the drying thresholds (the level of each hygroscopic class).
// A save is partial: a field that is not given keeps its stored value, a nullable field given as null is emptied, and an empty
// string is refused. Only the clear and the reset capabilities remove data. The form's own saves are unchanged.

/** A nullable number: omitted keeps the stored value, null empties it. */
const num = z.number().nullable().optional();
const yesNo = z.boolean().nullable().optional().describe("true or false; null empties the field; omitted keeps it");
/** A nullable text: omitted keeps the stored value, null empties it, an empty string is refused. */
const text = z.string().trim().min(1).nullable().optional();
/** A threshold is required and a number: a blank one is refused, it is emptied only by the reset capability. */
const threshold = z.union([z.number(), z.string().trim().min(1)]);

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
    description:
      "Save the given fields of the printer profile; the others keep their stored value. Null empties a field; a profile " +
      "left entirely empty is refused (use equipment_printer_clear to remove it).",
    kind: "write",
    actions: ["savePrinterAction"],
    input: z.object({
      name: text,
      max_nozzle_c: num.describe("degrees Celsius, 150 to 600"),
      max_bed_c: num.describe("degrees Celsius, 0 to 250"),
      enclosed: yesNo,
      heated_chamber: yesNo,
      max_chamber_c: num.describe("degrees Celsius, 30 to 300; needs a heated chamber"),
      heated_toolheads: z.number().int().nullable().optional().describe("1 to 16"),
      hardened_nozzle: yesNo,
      build_volume: text.describe("e.g. 220 x 220 x 250 mm"),
    }),
    run: (a) =>
      patchPrinter({
        name: a.name,
        maxNozzleC: a.max_nozzle_c,
        maxBedC: a.max_bed_c,
        enclosed: a.enclosed,
        heatedChamber: a.heated_chamber,
        maxChamberC: a.max_chamber_c,
        heatedToolheads: a.heated_toolheads,
        hardenedNozzle: a.hardened_nozzle,
        buildVolume: a.build_volume,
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
    description:
      "Save the given fields of the dryer profile; the others keep their stored value. Null empties a field; a profile " +
      "left entirely empty is refused (use equipment_dryer_clear to remove it).",
    kind: "write",
    actions: ["saveDryerAction"],
    input: z.object({
      name: text,
      min_c: num.describe("degrees Celsius, 20 to 150"),
      max_c: num.describe("degrees Celsius, 20 to 200; not below min_c"),
      zones: z.number().int().nullable().optional().describe("1 to 8"),
      capacity_spools: z.number().int().nullable().optional().describe("1 to 16"),
      power_w: num.describe("watts, 1 to 5000"),
    }),
    run: (a) =>
      patchDryer({
        name: a.name,
        minC: a.min_c,
        maxC: a.max_c,
        zones: a.zones,
        capacitySpools: a.capacity_spools,
        powerW: a.power_w,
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
    description:
      "Save the four drying thresholds, one per hygroscopic level. Each is required and must be a number: a blank one is " +
      "refused. One invalid value refuses the whole save.",
    kind: "write",
    actions: ["saveDryingThresholdsAction"],
    input: z.object({
      low: threshold,
      medium: threshold,
      high: threshold,
      very_high: threshold,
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
