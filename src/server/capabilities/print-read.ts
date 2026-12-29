import { z } from "zod";
import { AppError } from "@/i18n/errors";
import { OUTCOMES } from "../costs/params";
import { listPrints, loadPrint, printCost, printSpools, summarizePrints, type PrintSort } from "../prints";
import { spoolIdByCode } from "../stock";
import { defineCapability } from "./types";

// The prints as reads: the list of the Prints page with its filters, one page at a time, and one print the way its edit page
// shows it. The list is the page's own domain function; this file only slices it and names the fields. A read writes nothing.

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
const SORTS = ["recent", "name", "used"] as const satisfies readonly PrintSort[];

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const isRealDay = (v: string): boolean => {
  const [y, m, d] = v.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
};
const day = z
  .string()
  .regex(ISO_DAY, "a date, YYYY-MM-DD")
  .refine(isRealDay, "a real calendar day, YYYY-MM-DD")
  .optional()
  .describe("the print's date (its latest event; with group, the date of a logged use), YYYY-MM-DD; both ends inclusive");

/** The spool of a print as the page links it: its code and the profile it belongs to (the id is not shown). */
const spoolView = (s: { code: string; profileId: number }) => ({ code: s.code, profileId: s.profileId });

export const printReadCapabilities = [
  defineCapability({
    name: "print_list",
    description:
      "The prints, latest date first by default: label, note, project, failed flag, waste grams and failure reason (as stored), " +
      "date, grams used, event and spool counts, the spools " +
      "(by code), the printer and the material cost (null when unknown). Filter by a name search, failed only or the outcome, a date " +
      "range, a material, a maker, a filament profile, a colour, a printer profile, a spool code, a project, or unknown cost. " +
      "Without group each filter looks at the print as listed: its date is its latest event, and material, maker, profile and " +
      "colour match any of its events. With group (the key of a costs_projects line) the date range, material, maker, profile, " +
      "colour, printer and outcome work as on the costs page: the list holds the prints with a logged use that matches all of " +
      "them, so the line's filters and window give exactly its prints; grams, date and cost stay those of the whole print. " +
      "limit is 1 to 200 (default 50), offset the rows to skip; the answer carries the total, has_more and the totals of all " +
      "rows the filters leave. Writes nothing.",
    kind: "read",
    actions: [],
    input: z
      .object({
        q: z.string().optional().describe("a part of a name, case and accent blind; unnamed prints are not matched"),
        failed_only: z.boolean().optional().describe("only the failed prints"),
        sort: z.enum(SORTS).optional().describe("recent (default), name (A to Z) or used (most grams first)"),
        from: day,
        to: day,
        material: z.string().optional().describe("a material family, e.g. PLA"),
        maker: z.string().optional().describe("a manufacturer"),
        spool_code: z
          .string()
          .min(1)
          .optional()
          .describe("only the prints with an event on this spool; the code is the spool's code, as spool_list and spool_get give it"),
        cost_unknown: z.boolean().optional().describe("only the prints whose material cost is unknown"),
        project: z.string().optional().describe("only the prints of this project: the whole name, case and accent blind"),
        printer_profile_id: z.number().int().positive().optional().describe("only prints made on this printer profile"),
        profile_id: z.number().int().positive().optional().describe("only this filament profile"),
        color: z.string().optional().describe("colour name; empty or omitted: all"),
        outcome: z.enum(OUTCOMES).optional().describe("all prints, only the successful ones, or only the failed ones; default all"),
        group: z.string().min(1).optional().describe("the key of a costs_projects line: the prints of that line"),
        limit: z.number().int().min(1).max(MAX_LIMIT).optional().describe(`rows to return, 1 to ${MAX_LIMIT}; default ${DEFAULT_LIMIT}`),
        offset: z.number().int().min(0).optional().describe("rows to skip; default 0"),
      })
      .refine((a) => !a.from || !a.to || a.from <= a.to, "from is after to")
      .refine((a) => !(a.failed_only && a.outcome === "ok"), "failed_only and outcome ok exclude each other"),
    run: (a) => {
      const rows = listPrints(undefined, {
        q: a.q?.trim() || undefined,
        failedOnly: a.failed_only ?? false,
        sort: a.sort ?? "recent",
        from: a.from,
        to: a.to,
        material: a.material?.trim() || undefined,
        maker: a.maker?.trim() || undefined,
        // The domain filters by id: the code is resolved here, and an unknown code is stock.error.spoolNotFound (not_found).
        spoolId: a.spool_code === undefined ? undefined : spoolIdByCode(a.spool_code),
        costUnknown: a.cost_unknown ?? false,
        project: a.project,
        printerProfileId: a.printer_profile_id,
        profileId: a.profile_id,
        color: a.color?.trim() || undefined,
        outcome: a.outcome,
        group: a.group,
      });
      const limit = a.limit ?? DEFAULT_LIMIT;
      const offset = a.offset ?? 0;
      const page = rows.slice(offset, offset + limit);
      return {
        total: rows.length,
        offset,
        limit,
        has_more: offset + page.length < rows.length,
        totals: summarizePrints(rows),
        items: page.map((r) => ({
          id: r.id,
          name: r.name,
          label: r.label,
          unnamed: r.unnamed,
          note: r.note,
          project: r.project,
          failed: r.failed,
          wasteG: r.wasteG,
          failReason: r.failReason,
          at: r.at,
          usedG: r.usedG,
          eventCount: r.eventCount,
          spoolCount: r.spoolCount,
          spools: r.spools.map(spoolView),
          printerProfileId: r.printerProfileId,
          printerName: r.printerName,
          cost: r.cost,
        })),
      };
    },
  }),
  defineCapability({
    name: "print_get",
    description:
      "One print the way its edit page shows it: name, note, project, failed flag, waste grams, failure reason, printer profile id, the " +
      "spools by code, and the material cost (null when unknown). wasteG and failReason are the stored values: a failed print has " +
      "no wasteG (all of its grams are waste). An unknown id is not_found. Writes nothing.",
    kind: "read",
    actions: [],
    input: z.object({ print_id: z.number().int().positive() }),
    run: (a) => {
      const print = loadPrint(a.print_id);
      if (!print) throw new AppError("prints.error.notFound");
      return {
        id: print.id,
        name: print.name,
        note: print.note,
        project: print.project,
        failed: print.failed,
        wasteG: print.wasteG,
        failReason: print.failReason,
        printerProfileId: print.printerProfileId,
        spools: printSpools(print.id).map(spoolView),
        cost: printCost(print.id),
      };
    },
  }),
];
