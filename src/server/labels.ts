// The label of one place or one spool: what stands on it and the address its QR code carries. The label page and the
// capability both build it here. A read: it writes nothing.

import { getDb, type DBX } from "@/db/client";
import { tFor, type Locale } from "@/i18n/core";
import { AppError } from "@/i18n/errors";
import { placeLabel, spoolLabel, type LabelContent } from "@/lib/label-content";
import type { LocationKind } from "@/lib/location-path";
import { loadCatalog } from "./catalog";
import { locationTree } from "./locations";
import { spoolIdByCode } from "./stock/spool-event-add";

export type LabelTarget = { locationId: number } | { spoolCode: string };

/** A spool by its code, whatever its case, with its profile; null when no spool has it. */
export function spoolByCode(code: string, db: DBX = getDb()) {
  const wanted = code.trim().toUpperCase();
  for (const { profile, spools } of loadCatalog(db)) {
    const spool = spools.find((s) => s.code === wanted);
    if (spool) return { spool, profile };
  }
  return null;
}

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
  const { spool, profile } = spoolByCode(target.spoolCode, db)!;
  return spoolLabel(
    {
      code: spool.code,
      manufacturer: profile.manufacturer,
      material: profile.materialFamily,
      colorName: profile.colorName,
      diameterMm: profile.diameterMm,
      netWeightG: spool.initialWeightG ?? profile.netWeightG,
    },
    base,
    locale,
  );
}
