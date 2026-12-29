// The labels of places and spools: what stands on them and the address their QR code carries. The label page and the
// capability both build them here. A read: it writes nothing.

import { getDb, type DBX } from "@/db/client";
import { tFor, type Locale } from "@/i18n/core";
import { AppError } from "@/i18n/errors";
import { fmtRange } from "@/lib/format";
import {
  placeData,
  placeLabel,
  placeScanPath,
  spoolData,
  spoolLabel,
  spoolScanPath,
  type LabelContent,
  type LabelData,
  type LabelSpool,
} from "@/lib/label-content";
import type { LocationKind } from "@/lib/location-path";
import { loadCatalog } from "./catalog";
import { locationTree } from "./locations";
import { spoolIdByCode } from "./stock/spool-event-add";

export type LabelTarget = { locationId: number } | { spoolCode: string };

/** The most places and spools one page prints labels for. */
export const LABEL_SELECTION_MAX = 200;

type CatalogSpool = ReturnType<typeof findSpools>[number];

/** Every spool with its profile, from one read of the catalogue. */
function findSpools(db: DBX) {
  return loadCatalog(db).flatMap(({ profile, spools }) => spools.map((spool) => ({ profile, spool })));
}

/** A spool by its code, whatever its case, with its profile; null when no spool has it. */
export function spoolByCode(code: string, db: DBX = getDb()) {
  const wanted = code.trim().toUpperCase();
  return findSpools(db).find((s) => s.spool.code === wanted) ?? null;
}

const labelSpool = ({ profile, spool }: CatalogSpool): LabelSpool => ({
  code: spool.code,
  manufacturer: profile.manufacturer,
  material: profile.materialFamily,
  colorName: profile.colorName,
  diameterMm: profile.diameterMm,
  netWeightG: spool.initialWeightG ?? profile.netWeightG,
});

/** Throws AppError (not_found) for a target that names nothing. */
export function labelOf(target: LabelTarget, base: string, locale: Locale, db: DBX = getDb()): LabelContent {
  if ("locationId" in target) {
    const place = locationTree(db).find((n) => n.id === target.locationId);
    if (!place) throw new AppError("location.error.notFound");
    const kind = place.kind as LocationKind;
    return placeLabel({ code: place.code, name: place.name, path: place.path, kind }, tFor(locale)(`location.kind.${kind}`), base);
  }
  // the lookup of the writers: an unknown code is refused with the message that lists the codes there are
  spoolIdByCode(target.spoolCode.trim().toUpperCase(), db);
  return spoolLabel(labelSpool(spoolByCode(target.spoolCode, db)!), base, locale);
}

export type LabelKind = "place" | "bag" | "spool";

/** One thing to print a label for, with every text it can carry; the page chooses among them. */
export interface LabelItem {
  kind: LabelKind;
  code: string;
  url: string;
  title: string;
  /** what the list on the page says about it */
  sub: string;
  data: LabelData;
}

export type LabelSelection = { tooMany: number } | { tooMany: null; items: LabelItem[]; missing: number };

const temperatures = ({ profile }: CatalogSpool, locale: Locale): string => {
  const t = tFor(locale);
  const range = (min: number | null, max: number | null) => (min === null && max === null ? null : fmtRange(min, max, "°C", locale));
  const nozzle = range(profile.nozzleTempMinC, profile.nozzleTempMaxC);
  const bed = range(profile.bedTempMinC, profile.bedTempMaxC);
  const dry = range(profile.dryingTempC, profile.dryingTempC);
  return [nozzle, bed && t("labels.temps.bed", { value: bed }), dry && t("labels.temps.dry", { value: dry })].filter(Boolean).join(" · ");
};

/**
 * The labels of the chosen places (by id) and spools (by code), in the order given, each once. The tree and the catalogue are
 * read once, however many are chosen. Nothing is cut silently: over the limit nothing is built, and what names nothing is
 * counted.
 */
export function labelSelection(
  chosen: { places: readonly string[]; spools: readonly string[] },
  base: string,
  locale: Locale,
  db: DBX = getDb(),
): LabelSelection {
  const places = [...new Set(chosen.places)];
  const spools = [...new Set(chosen.spools.map((code) => code.trim().toUpperCase()))];
  const count = places.length + spools.length;
  if (count > LABEL_SELECTION_MAX) return { tooMany: count };

  const t = tFor(locale);
  const items: LabelItem[] = [];
  if (places.length > 0) {
    const tree = new Map(locationTree(db).map((n) => [String(n.id), n]));
    for (const id of places) {
      const place = tree.get(id);
      if (!place) continue;
      const kind = place.kind as LocationKind;
      const data = placeData({ code: place.code, path: place.path, kind }, t(`location.kind.${kind}`));
      items.push({
        kind: data.bag ? "bag" : "place",
        code: place.code,
        url: base + placeScanPath(place.code),
        title: place.name,
        sub: data.bag ? place.code : place.path,
        data,
      });
    }
  }
  if (spools.length > 0) {
    const catalog = new Map(findSpools(db).map((s) => [s.spool.code, s]));
    for (const code of spools) {
      const found = catalog.get(code);
      if (!found) continue;
      const data = spoolData(labelSpool(found), locale, temperatures(found, locale));
      items.push({
        kind: "spool",
        code,
        url: base + spoolScanPath(code),
        title: code,
        sub: [data.manufacturer, data.material, data.color].filter(Boolean).join(" · "),
        data,
      });
    }
  }
  return { tooMany: null, items, missing: count - items.length };
}
