import { z } from "zod";
import { addPrintEntry } from "../stock/print-entry";
import { setListedPrintsProject, updateListedPrintFacts } from "../stock/prints";
import { FAIL_REASONS } from "../stock/print-waste";
import { applyPrintCostRecalc, mergeSelectedPrints, planPrintCostRecalc, spoolIdByCode } from "../stock";
import { printRecalcView } from "./plan-views";
import { spoolStatesOf } from "./spool-read";
import { printMergeText } from "./confirm-text";
import { defineCapability } from "./types";

// The prints: one print is a name, a note, a failed flag, its waste grams or failure reason, and the spool lines it used
// filament from.

const printId = z.number().int().positive();
const wasteG = z
  .number()
  .nullable()
  .optional()
  .describe("a successful print only: grams of it that went to waste, a part of the grams used (not on top), at most their sum");
const failReason = z.enum(FAIL_REASONS).nullable().optional().describe("a failed print only: why it failed");
const project = z
  .string()
  .nullable()
  .optional()
  .describe("the project the print belongs to, at most 200 characters; blank or null: none");
/** The most prints one print_set_project call takes. */
const SET_PROJECT_MAX_PRINTS = 200;

export const printCapabilities = [
  defineCapability({
    name: "print_add",
    description:
      "Record one print on one or more spools, all or nothing. The cost is stored at the price in force now. " +
      "A line dated before a stored event of its spool is refused.",
    kind: "write",
    actions: ["addPrintEntryAction"],
    clientRef: true,
    input: z.object({
      name: z.string().min(1).describe("what was printed"),
      at: z.string().describe("a date or date-time"),
      note: z.string().nullable().optional(),
      project,
      failed: z.boolean().optional(),
      waste_g: wasteG,
      fail_reason: failReason,
      printer_profile_id: z
        .number()
        .int()
        .positive()
        .nullable()
        .optional()
        .describe("the printer profile the print was made on; omitted or null: no printer"),
      lines: z
        .array(z.strictObject({ spool_code: z.string().min(1), used_g: z.number() }))
        .describe("one line per spool the print used; used_g is the grams taken from it"),
    }),
    run: (a) => {
      const lines = a.lines.map((l) => ({ spoolId: spoolIdByCode(l.spool_code), usedG: l.used_g }));
      const id = addPrintEntry({
        name: a.name,
        at: a.at,
        note: a.note,
        project: a.project,
        failed: a.failed,
        wasteG: a.waste_g,
        failReason: a.fail_reason,
        printerProfileId: a.printer_profile_id,
        lines,
      });
      // append-only: `id` stays, `spools` are the unique spools of the lines after the write, in the order of first use
      return { id, spools: spoolStatesOf([...new Set(lines.map((l) => l.spoolId))]) };
    },
  }),
  defineCapability({
    name: "print_update",
    description:
      "Replace the name, the note and the failed flag of a print: send all three, a missing one is not kept. " +
      "An empty name is the unnamed print. Leave printer_profile_id out to keep the printer, send null for none. " +
      "Leave waste_g or fail_reason out to keep it, send null to clear it; the one the failed flag does not allow is cleared. " +
      "Leave project out to keep it, send null or a blank text to clear it.",
    kind: "write",
    actions: ["updatePrintAction"],
    idempotent: true,
    input: z.object({
      print_id: printId,
      name: z.string(),
      note: z.string().nullable(),
      failed: z.boolean(),
      waste_g: wasteG,
      fail_reason: failReason,
      printer_profile_id: z.number().int().positive().nullable().optional(),
      project,
    }),
    run: (a) =>
      updateListedPrintFacts(a.print_id, {
        name: a.name,
        note: a.note,
        failed: a.failed,
        wasteG: a.waste_g,
        failReason: a.fail_reason,
        printerProfileId: a.printer_profile_id,
        ...(a.project === undefined ? {} : { project: a.project }),
      }),
  }),
  defineCapability({
    name: "print_set_project",
    description:
      `Set the project of up to ${SET_PROJECT_MAX_PRINTS} prints at once, replacing the project each of them has; ` +
      "null clears it, a blank text is refused. All or nothing: one unknown id and nothing changes.",
    kind: "write",
    actions: ["setPrintProjectAction"],
    idempotent: true,
    input: z.object({
      print_ids: z.array(printId).min(1).max(SET_PROJECT_MAX_PRINTS),
      project: z.string().max(200).nullable().describe("the project, at most 200 characters; null clears it"),
    }),
    run: (a) => setListedPrintsProject(a.print_ids, a.project),
  }),
  defineCapability({
    name: "print_merge",
    description:
      "Merge prints into one: the source prints disappear and their spool lines and costs move to the target. This cannot be undone.",
    kind: "destructive",
    actions: ["mergePrintsAction"],
    input: z.object({ target_print_id: printId, source_print_ids: z.array(printId).min(1) }),
    confirmText: printMergeText,
    run: (a) => mergeSelectedPrints(a.target_print_id, a.source_print_ids),
  }),
  defineCapability({
    name: "print_cost_recalc_preview",
    description:
      "Show the cost of a print recalculated from today's prices, line by line, with a fingerprint. Writes nothing. " +
      "A deliberate repricing: call it only when the owner asks.",
    kind: "read",
    actions: ["recalcPrintCostAction"],
    input: z.object({ print_id: printId }),
    run: (a) => printRecalcView(planPrintCostRecalc(a.print_id)),
  }),
  defineCapability({
    name: "print_cost_recalc_apply",
    description:
      "Store the recalculated cost that print_cost_recalc_preview showed, with its fingerprint. The fingerprint guards against stale " +
      "data (it is not a confirmation of intent). Refused when the data changed since. A deliberate repricing: call it only when the owner asks.",
    kind: "write",
    actions: ["recalcPrintCostAction"],
    input: z.object({ print_id: printId, fingerprint: z.string().min(1) }),
    run: (a) => printRecalcView(applyPrintCostRecalc(a.print_id, a.fingerprint)),
  }),
];
