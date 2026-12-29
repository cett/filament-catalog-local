import { z } from "zod";
import { getDb, type DBX } from "@/db/client";
import { AppError, appMsg } from "@/i18n/errors";
import { optFailReason, optNum, optProject, optText, optWasteG } from "./input";
import { createPrint, logPrintCreated, PRINT_TEXT_MAX } from "./prints";
import { addSpoolEvent } from "./spools";

// The multi-spool entry: one print, logged on one or more spools, in one transaction. Either every line is
// written, or nothing is: a refused line (an unknown spool, a back-dated date) rolls the print and the earlier lines back.

/** Most spool lines one print can have on one form. */
export const PRINT_ENTRY_MAX_LINES = 20;

const line = z.object({
  spoolId: z.coerce.number().int().positive(appMsg("prints.error.pickSpool")),
  usedG: optNum(0, 20000, "spool.event.used").refine((v) => v !== null && v > 0, appMsg("validation.needUsed")),
});

export const printEntryInput = z.object({
  name: z.string().trim().min(1, appMsg("validation.needPrintName")).max(PRINT_TEXT_MAX),
  at: z
    .string()
    .trim()
    .min(8)
    .max(40)
    .refine((v) => !Number.isNaN(Date.parse(v)), appMsg("validation.invalidDate")),
  note: optText(PRINT_TEXT_MAX),
  project: optProject.optional(),
  failed: z.boolean().default(false),
  // of the whole print, not of a line: the waste is checked against the sum of the lines (print-waste.ts)
  wasteG: optWasteG.optional(),
  failReason: optFailReason.optional(),
  // the printer: empty means none; a number is a printer profile id
  printerProfileId: z.preprocess((v) => (v === "" || v == null ? null : Number(v)), z.number().int().positive().nullable()).default(null),
  lines: z.array(line).min(1, appMsg("prints.error.noLines")).max(PRINT_ENTRY_MAX_LINES),
});

/** What the entry form sends: the values as typed (strings from the form, numbers from tests); the schema checks them. */
export interface PrintEntryInput {
  name: string;
  at: string;
  note?: string | null;
  project?: string | null;
  failed?: boolean;
  wasteG?: number | string | null;
  failReason?: string | null;
  printerProfileId?: number | string | null;
  lines: { spoolId: number | string; usedG: number | string | null }[];
}

/**
 * Writes one print and one print_use event per line, on the spools the lines name. Returns the print's id. All or nothing: any
 * refused line throws, and the transaction writes none of the print or its events.
 */
export function addPrintEntry(input: PrintEntryInput, db: DBX = getDb()): number {
  const v = printEntryInput.parse(input);
  const write = (tx: DBX) => {
    const printId = createPrint(tx, {
      name: v.name,
      note: v.note,
      project: v.project,
      failed: v.failed,
      printerProfileId: v.printerProfileId,
      wasteG: v.wasteG ?? null,
      failReason: v.failReason,
      totalG: v.lines.reduce((sum, l) => sum + (l.usedG ?? 0), 0),
    });
    logPrintCreated(tx, printId, v.name);
    for (const l of v.lines) {
      try {
        addSpoolEvent(
          l.spoolId,
          {
            type: "print_use",
            at: v.at,
            remainingG: null,
            usedG: String(l.usedG),
            isEstimate: false,
            dryTempC: null,
            dryHours: null,
            newStatus: null,
            note: v.name,
            printFailed: v.failed,
          },
          tx,
          printId,
        );
      } catch (e) {
        // the spool-event wording asks for a summary and an approval, which this form has no step for: say what to do here
        if (e instanceof AppError && e.key === "stock.error.eventBackdated") throw new AppError("prints.error.lineBackdated");
        throw e;
      }
    }
    return printId;
  };
  return "rollback" in db ? write(db) : db.transaction((tx) => write(tx));
}
