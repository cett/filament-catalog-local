// The save of a profile that was filled from the catalogue. The form carries the catalogue id (and the two words the source row
// needs) in hidden fields; a manual save has none of them and goes the old way, untouched.
//
// What this adds to the plain create:
//  1. the "already there" rule once more, on the values the person is saving (two tabs, a race, a stale list): if the profile
//     matches one the app already has, nothing is saved and the existing profile is named;
//  2. a `sources` row for the catalogue (secondary source, the SpoolmanDB address, the fields the source stands behind), and the
//     provenance of those fields (and of the density row) pointing at it.
// Both happen in ONE transaction, so a failure leaves nothing behind. The catalogue id itself is NOT stored on the profile.
//
// Which fields the source stands behind is read from the SUBMITTED origins: the form keeps the "secondary" pick of a pre-filled
// field until the person changes it, so a field set to another origin (or cleared) is not claimed by the source.
import { and, eq } from "drizzle-orm";
import { getDb, schema, type DBX } from "@/db/client";
import { AppError } from "@/i18n/errors";
import { matchProfile } from "@/server/match";
import { insertSource, createProfile, profileInputSchema, type ProfileValues, type ProvenanceMap, type SpecInput } from "@/server/profiles";
import { storedT } from "@/server/settings";
import { SOURCE_TYPE, SOURCE_URL } from "./map";
import { identityOf } from "./identity";

/** What the form hands over about the catalogue entry it was filled from. */
export interface CatalogHidden {
  catalogId: string;
  /** "SpoolmanDB: <manufacturer>, <name>", or "" (the source row then carries the plain name). */
  title: string;
  /** When the list was fetched (ISO 8601), or "". */
  retrievedAt: string;
}

const ID_SHAPE = /^[\x21-\x7e]{1,200}$/;
const MAX_TITLE = 300;
const MAX_TIME = 40;

/** The hidden catalogue fields of a form, or null for a manual save (no id, or an id of a shape no catalogue entry has). */
export function readCatalogHidden(get: (name: string) => string): CatalogHidden | null {
  const catalogId = get("catalogId").trim();
  if (!ID_SHAPE.test(catalogId)) return null;
  return {
    catalogId,
    title: get("catalogTitle").trim().slice(0, MAX_TITLE),
    retrievedAt: get("catalogRetrievedAt").trim().slice(0, MAX_TIME),
  };
}

export function createProfileFromCatalog(
  values: ProfileValues,
  prov: ProvenanceMap,
  specs: SpecInput[],
  hidden: CatalogHidden,
  db: DBX = getDb(),
): number {
  const run = (tx: DBX): number => {
    // the rule of the list, once more, on what is about to be saved; a thrown parse error is the normal validation message
    const parsed = profileInputSchema.parse(values) as ProfileValues;
    const d = matchProfile(identityOf(parsed), tx);
    if (d.kind === "match") {
      const p = tx.select().from(schema.materialProfiles).where(eq(schema.materialProfiles.id, d.profileId)).get();
      const name = p ? [p.manufacturer, p.productName, p.colorName].filter(Boolean).join(" ") : String(d.profileId);
      throw new AppError("catalogFill.error.alreadyExists", { name });
    }

    const id = createProfile(values, prov, { specs, via: storedT(tx)("audit.via.catalog") }, tx);

    // the fields the source stands behind: the ones that still carry the "secondary" origin and hold a value
    const claimed = Object.entries(prov)
      .filter(([key, p]) => p?.origin === SOURCE_TYPE && parsed[key as keyof ProfileValues] != null)
      .map(([key]) => key);
    const densityClaimed = specs.some((s) => s.key === "density" && s.origin === SOURCE_TYPE);
    const sourceId = insertSource(
      id,
      {
        url: SOURCE_URL,
        title: hidden.title || "SpoolmanDB",
        sourceType: SOURCE_TYPE,
        retrievedAt: hidden.retrievedAt, // "" is stored as none (the source schema turns an empty text into null)
        fields: [...claimed, ...(densityClaimed ? ["density"] : [])],
        excerpt: null,
      },
      null,
      tx,
    );
    for (const field of claimed)
      tx.update(schema.fieldProvenance)
        .set({ sourceId })
        .where(and(eq(schema.fieldProvenance.profileId, id), eq(schema.fieldProvenance.field, field)))
        .run();
    if (densityClaimed)
      tx.update(schema.technicalSpecs)
        .set({ sourceId })
        .where(and(eq(schema.technicalSpecs.profileId, id), eq(schema.technicalSpecs.key, "density")))
        .run();
    return id;
  };
  // already inside a transaction (a test, an import): carry on in it
  return "rollback" in db ? run(db) : db.transaction((tx) => run(tx));
}
