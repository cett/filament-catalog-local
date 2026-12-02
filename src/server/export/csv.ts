import { getDb, schema } from "@/db/client";
import { FIELDS, camelToSnake } from "@/lib/fields";
import { loadCatalog } from "../catalog";

// ---- CSV --------------------------------------------------------------------------------

function csvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = typeof v === "boolean" ? (v ? "true" : "false") : String(v);
  if (/^[=+\-@\t\r]/.test(s) && typeof v === "string") s = `'${s}`; // táblázatkezelő-képlet injekció ellen
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const toCsv = (rows: unknown[][]) => "﻿" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
const head = (f: (typeof FIELDS)[number]) => (f.unit ? `${camelToSnake(f.key)} [${f.unit}]` : camelToSnake(f.key));

export function exportProfilesCsv(): string {
  const db = getDb();
  const sources = db.select().from(schema.sources).all();
  const prov = db.select().from(schema.fieldProvenance).all();
  const specs = db.select().from(schema.technicalSpecs).all();
  const rows = loadCatalog(db).sort((a, b) => a.profile.id - b.profile.id);
  const header = [
    "id",
    ...FIELDS.map(head),
    "technical_specs",
    "field_origins",
    "sources",
    "active_spools",
    "stock_g [g]",
    "stock_has_estimate",
    "is_demo",
  ];
  return toCsv([
    header,
    ...rows.map((r) => [
      r.profile.id,
      ...FIELDS.map((f) => (r.profile as Record<string, unknown>)[f.key]),
      specs
        .filter((s) => s.profileId === r.profile.id)
        .map((s) => `${s.key}=${s.valueNum ?? s.valueText}${s.unit ? " " + s.unit : ""}${s.testMethod ? ` (${s.testMethod})` : ""}`)
        .join(" | "),
      prov
        .filter((p) => p.profileId === r.profile.id)
        .map((p) => `${camelToSnake(p.field)}=${p.origin}`)
        .join(" | "),
      sources
        .filter((s) => s.profileId === r.profile.id)
        .map((s) => `${s.sourceType}: ${s.title ?? ""} ${s.url ?? ""}`.trim())
        .join(" | "),
      r.activeCount,
      r.stockG,
      r.hasEstimate,
      r.profile.isDemo,
    ]),
  ]);
}

export function exportSpoolsCsv(): string {
  const rows = loadCatalog();
  const header = [
    "code",
    "profile_id",
    "manufacturer",
    "product_name",
    "material_family",
    "color_name",
    "status",
    "initial_weight_g [g]",
    "remaining_g [g]",
    "remaining_origin",
    "stock_basis",
    "purchased_at",
    "seller",
    "unit_price",
    "effective_price",
    "effective_price_is_computed",
    "currency",
    "received_at",
    "opened_at",
    "last_measured_at",
    "location",
    "storage_method",
    "moisture_state",
    "notes",
  ];
  return toCsv([
    header,
    ...rows.flatMap((r) =>
      r.spools.map((s) => [
        s.code,
        r.profile.id,
        r.profile.manufacturer,
        r.profile.productName,
        r.profile.materialFamily,
        r.profile.colorName,
        s.status,
        s.initialWeightG,
        s.remainingG,
        s.remainingOrigin,
        s.stockBasis,
        s.purchasedAt,
        s.seller,
        s.cost?.unitPrice,
        s.cost?.effective,
        s.cost?.computed,
        s.cost?.currency,
        s.receivedAt,
        s.openedAt,
        s.lastMeasuredAt,
        s.location,
        s.storageMethod,
        s.moistureState,
        s.notes,
      ]),
    ),
  ]);
}

export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] ?? "";
  const delim = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [],
    cell = "",
    q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else q = false;
      } else cell += c;
    } else if (c === '"') q = true;
    else if (c === delim) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      if (row.some((x) => x !== "")) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x !== "")) rows.push(row);
  return rows;
}
