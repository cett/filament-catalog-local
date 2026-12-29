import { z } from "zod";
import { clearDryingThresholds, saveDryingThresholds } from "../drying-settings";
import {
  addDryer,
  clearDryer,
  clearPrinter,
  deleteDryer,
  getEquipment,
  listDryers,
  patchDryer,
  patchPrinter,
  updateDryer,
} from "../equipment";
import { dryerClearText, dryerDeleteText, dryingThresholdsResetText, printerClearText } from "./confirm-text";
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
    description:
      "Read the printer, the default dryer, the list of every dryer (dryers, each with its id and isDefault) and the drying " +
      "thresholds of the owner. Writes nothing.",
    kind: "read",
    actions: ["getEquipmentAction"],
    input: z.object({}),
    run: () => ({ ...getEquipment(), dryers: listDryers() }),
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
    confirmText: printerClearText,
    run: () => clearPrinter(),
  }),
  defineCapability({
    name: "equipment_dryer_save",
    description:
      "Save the given fields of the default dryer profile; the others keep their stored value. Null empties a field; a profile " +
      "left entirely empty is refused (use equipment_dryer_clear to remove it). Other dryers: equipment_dryer_update.",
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
    description:
      "Remove the default dryer profile; the next dryer by id becomes the default. The other profiles and the stock are not touched.",
    kind: "destructive",
    actions: ["clearDryerAction"],
    input: z.object({}),
    confirmText: dryerClearText,
    run: () => clearDryer(),
  }),
  defineCapability({
    name: "equipment_dryer_add",
    description:
      "Add a dryer to the list. The name is required and unique among the dryers (letter case and surrounding spaces do not " +
      "count). The first dryer added becomes the default one; later ones do not. Returns the new dryer with its id.",
    kind: "write",
    clientRef: true,
    actions: ["addDryerAction"],
    input: z.object({
      name: z.string().trim().min(1).max(120),
      min_c: num.describe("degrees Celsius, 20 to 150"),
      max_c: num.describe("degrees Celsius, 20 to 200; not below min_c"),
      zones: z.number().int().nullable().optional().describe("1 to 8"),
      capacity_spools: z.number().int().nullable().optional().describe("1 to 16"),
      power_w: num.describe("watts, 1 to 5000"),
    }),
    run: (a) =>
      addDryer({
        name: a.name,
        minC: a.min_c,
        maxC: a.max_c,
        zones: a.zones,
        capacitySpools: a.capacity_spools,
        powerW: a.power_w,
      }),
  }),
  defineCapability({
    name: "equipment_dryer_update",
    description:
      "Save the given fields of one dryer, by id; the others keep their stored value. Null empties a field; a dryer left entirely " +
      "empty is refused. default: true makes this dryer the default one (the others stop being it). Name rules as equipment_dryer_add.",
    kind: "write",
    idempotent: true,
    actions: ["updateDryerAction"],
    input: z.object({
      dryer_id: z.number().int().describe("the dryer's id, from equipment_get"),
      name: text,
      min_c: num.describe("degrees Celsius, 20 to 150"),
      max_c: num.describe("degrees Celsius, 20 to 200; not below min_c"),
      zones: z.number().int().nullable().optional().describe("1 to 8"),
      capacity_spools: z.number().int().nullable().optional().describe("1 to 16"),
      power_w: num.describe("watts, 1 to 5000"),
      default: z.literal(true).optional().describe("true makes this dryer the default one"),
    }),
    run: (a) =>
      updateDryer(a.dryer_id, {
        name: a.name,
        minC: a.min_c,
        maxC: a.max_c,
        zones: a.zones,
        capacitySpools: a.capacity_spools,
        powerW: a.power_w,
        default: a.default,
      }),
  }),
  defineCapability({
    name: "equipment_dryer_delete",
    description:
      "Remove one dryer, by id. If it was the default one, the next dryer by id becomes the default. The storage places bound to " +
      "it stay, without a dryer; unlinked_locations says how many there were. The other profiles and the stock are not touched.",
    kind: "destructive",
    idempotent: true,
    actions: ["deleteDryerAction"],
    input: z.object({ dryer_id: z.number().int().describe("the dryer's id, from equipment_get") }),
    confirmText: dryerDeleteText,
    run: (a) => {
      const { deleted, unlinkedLocations } = deleteDryer(a.dryer_id);
      return { deleted, unlinked_locations: unlinkedLocations };
    },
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
    confirmText: dryingThresholdsResetText,
    run: () => clearDryingThresholds(),
  }),
];
