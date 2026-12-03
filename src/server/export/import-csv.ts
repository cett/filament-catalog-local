import { getDb } from "@/db/client";
import { DEFAULT_LOCALE, tFor, type TFn } from "@/i18n/core";
import { FIELD_BY_SNAKE } from "@/lib/fields";
import { translateError } from "@/i18n/errors";
import { audit } from "../audit";
import { matchProfile } from "../match";
import { createProfile, profileInputSchema, type ProfileValues } from "../profiles";
import { storedT } from "../settings";
import { parseCsv } from "./csv";

export interface BulkImportReport {
  created: number;
  skipped: number;
  errors: string[];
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
