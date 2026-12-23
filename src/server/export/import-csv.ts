import { getDb } from "@/db/client";
import { DEFAULT_LOCALE, tFor, type TFn } from "@/i18n/core";
import { FIELD_BY_SNAKE } from "@/lib/fields";
import { translateError } from "@/i18n/errors";
import { audit } from "../audit";
import { matchProfile } from "../match";
import { createProfile, profileInputSchema, type ProfileValues } from "../profiles";
import { storedT } from "../settings";
import { parseCsv } from "./csv";

/** How many skipped uncertain profiles the report names; the count itself is always complete. */
export const UNCERTAIN_NAMES_SHOWN = 3;

export interface BulkImportReport {
  created: number;
  /** Every row that was not imported because a stored profile exists: exact matches AND uncertain ones. */
  skipped: number;
  errors: string[];
  /**
   * The uncertain part of `skipped` (the matcher said `review`): the count and the first few profile names.
   * Present only when at least one row was uncertain, so that a report of an import without any stays as it was.
   */
  uncertain?: { count: number; names: string[] };
  /**
   * The purchases the JSON import wrote in another currency than the system currency (as they are, nothing converted), with the
   * system currency. Present only when there is at least one.
   */
  otherCurrency?: { count: number; system: string };
  /**
   * The refs of the purchases the JSON import wrote without their shop address (the address was not an http(s) link that fits).
   * Present only when there is at least one.
   */
  shopUrlDropped?: number[];
}

/** One rule for both import branches: an uncertain row is skipped, counted in `skipped` and in its own counter. */
export function skipUncertain(report: BulkImportReport, name: string): void {
  report.skipped++;
  const u = (report.uncertain ??= { count: 0, names: [] });
  u.count++;
  if (u.names.length < UNCERTAIN_NAMES_SHOWN) u.names.push(name);
}

/** CSV → anyagprofilok. Fejléc: a mezők snake_case kulcsai (az exporttal megegyezően, az egység-jelölés elhagyható). */
export function importProfilesCsv(text: string, t: TFn = tFor(DEFAULT_LOCALE)): BulkImportReport {
  const rows = parseCsv(text);
  const report: BulkImportReport = { created: 0, skipped: 0, errors: [] };
  if (rows.length < 2) return { ...report, errors: [t("import.error.noRows")] };
  const cols = rows[0].map((h) => FIELD_BY_SNAKE[h.replace(/\s*\[.*\]\s*$/, "").trim()] ?? null);
  if (!cols.some((c) => c?.key === "productName"))
    return { ...report, errors: [t("import.error.missingColumn", { column: "product_name" })] };
  const db = getDb();
  rows.slice(1, 2001).forEach((r, idx) => {
    const values: ProfileValues = {};
    cols.forEach((f, i) => {
      if (!f) return;
      const raw = (r[i] ?? "").trim().replace(/^'(?=[=+\-@])/, "");
      values[f.key] = raw === "" ? null : raw;
    });
    const parsed = profileInputSchema.safeParse(values);
    if (!parsed.success) {
      report.errors.push(t("import.error.row", { row: idx + 2, message: translateError(parsed.error, t).slice(0, 3).join("; ") }));
      return;
    }
    const v = parsed.data as ProfileValues;
    const d = matchProfile(
      {
        brand: String(v.brand ?? v.manufacturer),
        manufacturer: String(v.manufacturer),
        product_name: String(v.productName),
        sku: v.sku as string | null,
        material: v.materialNameRaw as string | null,
        material_family: v.materialFamily as string,
        color: v.colorName as string | null,
        diameter_mm: v.diameterMm as number | null,
        net_weight_g: v.netWeightG as number | null,
      },
      db,
    );
    if (d.kind === "review") {
      skipUncertain(report, String(v.productName));
      return;
    }
    if (d.kind !== "new") {
      report.skipped++;
      return;
    }
    createProfile(v, {}, { via: storedT(db)("audit.via.csv") }, db);
    report.created++;
  });
  if (report.created)
    audit("system", null, "csv-import", storedT(db)("audit.import.csv", { created: report.created, skipped: report.skipped }));
  return report;
}
