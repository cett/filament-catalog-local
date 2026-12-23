import { eq, inArray } from "drizzle-orm";
import { getDb, schema, type DBX } from "@/db/client";
import { audit } from "../audit";
import { createProfile, insertNote, insertSource, savePrintProfile } from "../profiles";
import { storedT } from "../settings";
import { reindexAll } from "../search";
import { demos } from "./data";
import { loadStock } from "./stock-steps";
import { pruneEmptyPrints } from "../stock/prints";

// DEMO adatok: kitalált gyártók és boltok, example.com hivatkozások. Semmilyen valós vagy személyes adat.
// Minden rekord `isDemo` jelölést kap, így egy lépésben törölhető (removeDemo). A scripts/seed.ts és a felület is ezt hívja.

const S = schema;

/** Vannak-e betöltött DEMO profilok? */
export function hasDemo(db: DBX = getDb()): boolean {
  return (
    db.select({ id: S.materialProfiles.id }).from(S.materialProfiles).where(eq(S.materialProfiles.isDemo, true)).limit(1).all().length > 0
  );
}

/** Az összes DEMO rekord törlése (tekercsek, vásárlások, profilok). A nem DEMO adathoz nem nyúl. */
export function removeDemo(db: DBX = getDb()): void {
  // the removal is logged only when it removed something: a second click, or a database that never had the demo, writes no row
  let removed = 0;
  const run = (tx: DBX) => {
    removed += tx.delete(S.spools).where(eq(S.spools.isDemo, true)).run().changes;
    removed += tx.delete(S.purchases).where(eq(S.purchases.isDemo, true)).run().changes;
    const ids = tx
      .select({ id: S.materialProfiles.id })
      .from(S.materialProfiles)
      .where(eq(S.materialProfiles.isDemo, true))
      .all()
      .map((r) => r.id);
    if (ids.length) {
      tx.delete(S.spools).where(inArray(S.spools.profileId, ids)).run();
      tx.delete(S.purchaseItems).where(inArray(S.purchaseItems.profileId, ids)).run();
      removed += tx.delete(S.materialProfiles).where(inArray(S.materialProfiles.id, ids)).run().changes;
    }
    // the spools above took their events (and the prints those events held) with them
    pruneEmptyPrints(tx);
  };
  db.transaction((tx) => run(tx));
  reindexAll(db);
  if (removed > 0) audit("system", null, "demo-remove", storedT(db)("audit.demo.remove"), db);
}

export interface DemoSummary {
  profiles: number;
  spools: number;
  purchases: number;
}

/** DEMO adatok betöltése. Ha már be vannak töltve, nem csinál semmit (null). */
export function loadDemo(db: DBX = getDb()): DemoSummary | null {
  if (hasDemo(db)) return null;
  const ids = db.transaction((tx) =>
    demos.map((d) => {
      const id = createProfile(d.v, d.prov ?? {}, { isDemo: true, specs: d.specs, via: "DEMO seed" }, tx);
      insertSource(
        id,
        {
          url: String(d.v.datasheetUrl),
          title: `${d.v.productName} – DEMO termékoldal`,
          sourceType: "manufacturer",
          retrievedAt: "2026-10-01T10:00:00Z",
          fields: ["nozzle_temp_min_c", "nozzle_temp_max_c", "bed_temp_min_c", "bed_temp_max_c", "drying_temp_c"],
          excerpt: "DEMO kivonat – kitalált forrás, csak a felület bemutatására.",
        },
        null,
        tx,
      );
      return id;
    }),
  );
  const [plaBasic, plaSilk, petg, asa, pacf, tpu, plaMatte] = ids;

  loadStock({ plaBasic, plaSilk, petg, asa, pacf, tpu, plaMatte }, db);

  savePrintProfile(
    plaBasic,
    {
      name: "DEMO – 0,20 mm minőségi",
      slicer: "Orca Slicer",
      printer: "DEMO nyomtató",
      nozzleDiameterMm: 0.4,
      nozzleMaterial: "Edzett acél",
      version: "v1",
      settings: {
        nozzle_temp_c: 215,
        bed_temp_c: 55,
        chamber: "ki, ajtó nyitva",
        fan_pct: 100,
        outer_wall_speed_mms: 120,
        flow_ratio: 0.98,
        pressure_advance: 0.022,
      },
      origin: "own",
      notes: "DEMO profil – saját hangolás mintája.",
    },
    undefined,
    db,
  );
  savePrintProfile(
    petg,
    {
      name: "DEMO – szívós funkcionális",
      slicer: "Orca Slicer",
      printer: "DEMO nyomtató",
      nozzleDiameterMm: 0.4,
      nozzleMaterial: "Edzett acél",
      version: "v2",
      settings: { nozzle_temp_c: 245, bed_temp_c: 80, chamber_temp_c: 35, fan_pct: 40, max_volumetric_flow_mm3s: 11 },
      origin: "own",
      notes: null,
    },
    undefined,
    db,
  );
  insertNote(plaBasic, { body: "DEMO megjegyzés: 215 °C-on a legszebb a felület, 225 fölött szálazik.", notedAt: "2026-10-05" }, db);
  insertNote(pacf, { body: "DEMO megjegyzés: szárítás nélkül pattog és gyenge a rétegtapadás.", notedAt: "2026-10-29" }, db);

  reindexAll(db);
  audit("system", null, "demo-load", storedT(db)("audit.demo.load"), db);
  return {
    profiles: db.select().from(S.materialProfiles).where(eq(S.materialProfiles.isDemo, true)).all().length,
    spools: db.select().from(S.spools).where(eq(S.spools.isDemo, true)).all().length,
    purchases: db.select().from(S.purchases).where(eq(S.purchases.isDemo, true)).all().length,
  };
}
