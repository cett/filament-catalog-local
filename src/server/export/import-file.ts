import type { TFn } from "@/i18n/core";
import { errKind, log } from "@/lib/log";
import { importJsonExport, importProfilesCsv, type BulkImportReport } from "@/server/export";

/** The largest import file: 20 MiB. */
export const IMPORT_MAX_BYTES = 20 * 1024 * 1024;

/** Why a file cannot be imported at all (before any row is read). The i18n key of each is in IMPORT_REFUSAL_KEY. */
export type ImportRefusal = "no_file" | "too_large" | "unreadable";

export const IMPORT_REFUSAL_KEY = {
  no_file: "common.noFile",
  too_large: "data.import.tooLarge",
  unreadable: "data.import.unreadable",
} as const;

export type ImportFileResult =
  { ok: true; report: BulkImportReport & { spools: number; purchases: number } } | { ok: false; refusal: ImportRefusal };

/**
 * Brings in one import file: a CSV of the filament profiles, or the JSON export of the app (the name only picks the format). The
 * result is the structured report: the counts, the skipped rows, the warnings and the error lines. The status line is built from
 * it by importSummary, so the page and the capability say the same.
 */
export function importDataFile(fileName: string, bytes: Buffer, t: TFn): ImportFileResult {
  if (bytes.length === 0) return { ok: false, refusal: "no_file" };
  if (bytes.length > IMPORT_MAX_BYTES) return { ok: false, refusal: "too_large" };
  // TextDecoder drops a leading byte order mark, as File.text() does: the file reads the same whichever way it came
  const text = new TextDecoder().decode(bytes);
  try {
    const report = /\.csv$/i.test(fileName)
      ? { ...importProfilesCsv(text, t), spools: 0, purchases: 0 }
      : importJsonExport(JSON.parse(text), t);
    return { ok: true, report };
  } catch (e) {
    // Only the kind of error goes to the log (errKind: its name and string code), never its message: the message of a JSON.parse
    // error quotes a piece of the file. Never the file name or its content either; the user still gets the same message.
    log.warn("import_file.unreadable", errKind(e));
    return { ok: false, refusal: "unreadable" };
  }
}
