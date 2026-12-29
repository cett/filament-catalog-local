import { eq } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { DEFAULT_LOCALE, tFor, type TFn } from "@/i18n/core";
import { FIELD_BY_SNAKE, ORIGINS, type Origin } from "@/lib/fields";
import { isHttpUrl, SHOP_URL_MAX } from "@/lib/normalize";
import { errFields, log } from "@/lib/log";
import { translateError } from "@/i18n/errors";
import { audit } from "../audit";
import { matchProfile } from "../match";
import {
  insertNote,
  insertSource,
  addSpec,
  createProfile,
  profileInputSchema,
  savePrintProfile,
  type ProfileValues,
  type ProvenanceMap,
} from "../profiles";
import { reindexProfile } from "../search";
import { storedT } from "../settings";
import { hasFinancialData, resolveSystemCurrency, setSystemCurrency } from "../system-currency";
import { SYSTEM_CURRENCIES } from "@/lib/system-currency";
import { nextSpoolCode, syncSpoolDrying } from "../stock";
import { fillUnknownCosts } from "../stock/fill-costs";
import { setSpoolLocation } from "../stock/spool-location";
import { importDryers } from "./import-dryers";
import { importLocations } from "./import-locations";
import { importedProject } from "../stock/print-project";
import { createPrint } from "../stock/prints";
import { importedFacts } from "../stock/print-waste";
import { skipUncertain, type BulkImportReport } from "./import-csv";
import { exportFileSchema } from "./import-schema";

/**
 * The shop address of an imported purchase: kept only when it is an http(s) link of at most SHOP_URL_MAX characters. Anything
 * else (a `javascript:` value, a file path) is stored as null, and the purchase is imported all the same.
 */
function importedShopUrl(raw: string | null | undefined): string | null {
  const v = (raw ?? "").trim();
  return v !== "" && v.length <= SHOP_URL_MAX && isHttpUrl(v) ? v : null;
}

/**
 * Saját JSON export visszaolvasása (költöztetés / visszaállítás). Hozzáfűző jellegű:
 * - a pontosan egyező meglévő profilokat nem duplikálja, a rendelések és tekercsek viszont a meglévő profilhoz kötődnek;
 * - a bizonytalan egyezésű (`review`) profilt kihagyja és külön számolja; az erre hivatkozó rendelés egészben kimarad
 *   (hibasorral), mert egy rendelés vagy minden tételével kerül be, vagy sehogy; a kimaradt rendelés tekercsei is kimaradnak;
 * - ugyanaz a rendelés (eladó, rendelésszám, dátum, pénznem, végösszeg és azonos tételek) nem kerül be újra;
 * - tekercset csak az új profilokhoz, vagy a most felvett rendelési tételhez kötődőt hoz létre: egy meglévő profil
 *   rendelés nélküli tekercse kimarad, mert nem dönthető el, hogy nem ugyanaz-e, ami már megvan.
 */
export function importJsonExport(raw: unknown, t: TFn = tFor(DEFAULT_LOCALE)): BulkImportReport & { spools: number; purchases: number } {
  const parsed = exportFileSchema.safeParse(raw);
  if (!parsed.success)
    return {
      created: 0,
      skipped: 0,
      spools: 0,
      purchases: 0,
      errors: parsed.error.issues.slice(0, 10).map((i) => `${i.path.join(".")}: ${i.message}`),
    };
  const data = parsed.data;
  const report: BulkImportReport & { spools: number; purchases: number } = { created: 0, skipped: 0, spools: 0, purchases: 0, errors: [] };
  const db = getDb();
  const isOrigin = (o: unknown): o is Origin => (ORIGINS as readonly string[]).includes(o as string);

  db.transaction((tx) => {
    const stored = storedT(tx);
    // the dryers before the places that name them, and the places before the spools that link to them
    importDryers(data.dryers, tx, report.errors, t);
    const placeMap = importLocations(data.locations, tx, report.errors, t);
    // profiles whose search text a spool of this file changes, the stored ones included
    const spoolProfiles = new Set<number>();
    const profileMap = new Map<number, number>(); // profiles created now: ref -> new id
    const existingMap = new Map<number, number>(); // existing (exactly matching) profiles: ref -> existing id
    for (const p of data.profiles) {
      const values: ProfileValues = {};
      for (const [k, v] of Object.entries(p.fields)) {
        const f = FIELD_BY_SNAKE[k];
        if (f) values[f.key] = v as string | number | boolean | null;
      }
      const check = profileInputSchema.safeParse(values);
      if (!check.success) {
        report.errors.push(t("import.error.profile", { ref: p.ref, message: translateError(check.error, t)[0] ?? "" }));
        continue;
      }
      const v = check.data as ProfileValues;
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
        tx,
      );
      // The same rule as the CSV branch: only `new` is created. A `review` (uncertain) is skipped and counted on its own, so
      // re-importing the own export (or two identical stored profiles) can never double a profile.
      if (d.kind === "review") {
        // Two rows of this very file that differ in one attribute (the same SKU, another colour) are two products, not a stored
        // profile edited in place. So when EVERY candidate was created by this run, the row is created like a `new` one. A candidate
        // that was stored before the import keeps the skip: an edited stored profile is never doubled.
        const createdNow = new Set(profileMap.values());
        const onlyOwnRows = d.candidates.length > 0 && d.candidates.every((c) => createdNow.has(c.profile_id));
        if (!onlyOwnRows) {
          skipUncertain(report, String(v.productName));
          continue;
        }
      }
      if (d.kind === "match") {
        // The profile exists: it is not created again, but the purchases and spools of this file attach to the existing one.
        // Only this branch fills the map: a skipped `review` profile is in neither map, so a purchase that refers to it is
        // left out as a whole (see below).
        existingMap.set(p.ref, d.profileId);
        report.skipped++;
        continue;
      }
      const prov: ProvenanceMap = {};
      for (const [k, pv] of Object.entries(p.provenance)) {
        const f = FIELD_BY_SNAKE[k];
        if (f && isOrigin(pv.origin)) prov[f.key] = { origin: pv.origin };
      }
      const id = createProfile(v, prov, { isDemo: p.is_demo, via: stored("audit.via.json") }, tx);
      profileMap.set(p.ref, id);
      const srcMap = new Map<number, number>();
      for (const s of p.sources) {
        const st = ["manufacturer", "seller", "secondary", "email", "own"].includes(s.source_type)
          ? (s.source_type as "manufacturer")
          : "secondary";
        try {
          srcMap.set(
            s.ref,
            insertSource(
              id,
              {
                url: s.url ?? null,
                title: s.title || stored("import.untitled"),
                sourceType: st,
                retrievedAt: s.retrieved_at ?? null,
                fields: s.fields,
                excerpt: s.excerpt?.slice(0, 600) ?? null,
              },
              null,
              tx,
            ),
          );
        } catch (e) {
          // the profile reference is already in the report line; the log gets the error only
          log.warn("import_json.bad_source", errFields(e));
          report.errors.push(t("import.error.badSource", { ref: p.ref }));
        }
      }
      for (const s of p.technical_specs)
        if (s.value !== null)
          addSpec(
            tx,
            id,
            {
              key: s.key,
              label: s.label,
              value: s.value,
              unit: s.unit,
              testMethod: s.test_method,
              origin: isOrigin(s.origin) ? s.origin : null,
            },
            s.source_ref ? (srcMap.get(s.source_ref) ?? null) : null,
          );
      for (const n of p.notes) insertNote(id, { body: n.body, notedAt: n.noted_at }, tx);
      for (const x of p.print_profiles)
        savePrintProfile(
          id,
          {
            name: x.name,
            slicer: x.slicer,
            printer: x.printer,
            nozzleDiameterMm: x.nozzle_diameter_mm ?? null,
            nozzleMaterial: x.nozzle_material,
            version: x.version,
            settings: x.settings,
            origin: isOrigin(x.origin) ? x.origin : "own",
            notes: x.notes,
          },
          undefined,
          tx,
        );
      reindexProfile(id, tx);
      report.created++;
    }

    // A purchase goes in whole (with every item and spool) or not at all. Before, the item of an existing profile was dropped while the
    // purchase still went in with the full total (data loss on a mixed purchase). The same purchase (seller, order reference,
    // date, currency, total) WITH the same items is not inserted again, so re-importing the own export does not duplicate it.
    // Two different purchases that share the header (a common case without an order reference) stay two purchases because
    // the items are part of the identity. The check is a count: the stored purchases of each identity are counted before the
    // first insert, and every purchase of the file that finds a free stored one uses it up and is skipped. A purchase inserted
    // by this run is not counted, so two identical purchases inside one file are both imported unless the database had them.
    const resolveProfile = (ref: number) => profileMap.get(ref) ?? existingMap.get(ref);
    type ItemKey = [number, string | null, number, number | null, number | null, number | null];
    const identity = (head: [string | null, string | null, string | null, string, number | null], items: ItemKey[]): string =>
      JSON.stringify([...head, items.map((i) => JSON.stringify(i)).sort()]);
    const storedCount = new Map<string, number>();
    {
      const itemsOf = new Map<number, ItemKey[]>();
      for (const it of tx.select().from(schema.purchaseItems).all()) {
        const list = itemsOf.get(it.purchaseId) ?? [];
        list.push([it.profileId, it.variant, it.quantity, it.unitPrice, it.shippingShare, it.discountShare]);
        itemsOf.set(it.purchaseId, list);
      }
      for (const p of tx.select().from(schema.purchases).all()) {
        const key = identity([p.seller, p.orderReference, p.purchasedAt, p.currency, p.orderTotal], itemsOf.get(p.id) ?? []);
        storedCount.set(key, (storedCount.get(key) ?? 0) + 1);
      }
    }
    const itemMap = new Map<number, number>();
    // Items of a purchase that is left out because one of its profiles cannot be resolved. Their spools are left out too: the
    // purchase is whole-or-nothing, and a spool imported without its purchase would be imported a second time (now linked to
    // the purchase) when the same file is imported again after the uncertain profile has been resolved.
    const skippedItems = new Set<number>();
    // The currency of the purchases. An import is a restore too, so it never drops a purchase for its currency and never converts:
    //  - into a database without purchases whose system currency was never chosen, a file whose purchases are all in ONE supported
    //    currency sets the system currency to it (an EUR backup restored on a fresh install stays EUR, not "HUF");
    //  - any other purchase in another currency is written as it is, like the purchases of a 0.3.0 database, and counted: the
    //    status line says so, and the Settings page shows the count as it does for an upgraded mixed database.
    const resolved = resolveSystemCurrency(tx);
    if (resolved.source === "default" && !hasFinancialData(tx)) {
      const codes = [...new Set(data.purchases.filter((pu) => pu.items.length > 0).map((pu) => pu.currency))];
      const only = codes.length === 1 ? SYSTEM_CURRENCIES.find((c) => c === codes[0]) : undefined;
      if (only !== undefined && only !== resolved.currency) setSystemCurrency(only, tx);
    }
    const system = resolveSystemCurrency(tx).currency;
    for (const pu of data.purchases) {
      if (!pu.items.length) continue;
      if (pu.items.some((i) => resolveProfile(i.profile_ref) === undefined)) {
        for (const i of pu.items) skippedItems.add(i.ref);
        // The spools of THIS purchase only (skippedItems also holds the earlier skipped ones): the loss is named, not silent.
        const lost = data.spools.filter((s) => pu.items.some((i) => i.ref === s.purchase_item_ref)).length;
        report.errors.push(t("import.error.purchaseSkipped", { ref: pu.ref, spools: lost }));
        continue;
      }
      const key = identity(
        [pu.seller ?? null, pu.order_reference ?? null, pu.purchased_at ?? null, pu.currency, pu.order_total ?? null],
        pu.items.map((i): ItemKey => [
          resolveProfile(i.profile_ref) as number,
          i.variant ?? null,
          i.quantity,
          i.unit_price ?? null,
          i.shipping_share ?? null,
          i.discount_share ?? null,
        ]),
      );
      const free = storedCount.get(key) ?? 0;
      if (free > 0) {
        storedCount.set(key, free - 1); // this stored purchase is used up: it stands for this one of the file
        continue;
      }
      // A shop address that is not kept is named, not dropped in silence: the purchase comes in without it, and the status
      // line says so (only for a purchase that is really written, not for one skipped as a duplicate). The address itself is not
      // quoted: it may carry a password or a token of the shop link.
      const sellerUrl = importedShopUrl(pu.seller_url);
      if (sellerUrl === null && (pu.seller_url ?? "").trim() !== "") {
        report.errors.push(t("import.error.shopUrlDropped", { ref: pu.ref, max: SHOP_URL_MAX }));
        (report.shopUrlDropped ??= []).push(pu.ref);
      }
      const row = tx
        .insert(schema.purchases)
        .values({
          purchasedAt: pu.purchased_at ?? null,
          seller: pu.seller ?? null,
          sellerUrl,
          orderReference: pu.order_reference ?? null,
          currency: pu.currency,
          shippingTotal: pu.shipping_total ?? null,
          discountTotal: pu.discount_total ?? null,
          orderTotal: pu.order_total ?? null,
          sourceKind: pu.source_kind,
          sourceReference: pu.source_reference ?? null,
          notes: pu.notes ?? null,
          isDemo: pu.is_demo ?? false,
        })
        .returning({ id: schema.purchases.id })
        .get();
      report.purchases++;
      if (pu.currency !== system) {
        const other = (report.otherCurrency ??= { count: 0, system });
        other.count++;
      }
      for (const i of pu.items) {
        const ir = tx
          .insert(schema.purchaseItems)
          .values({
            purchaseId: row.id,
            profileId: resolveProfile(i.profile_ref) as number,
            variant: i.variant ?? null,
            quantity: i.quantity,
            unitPrice: i.unit_price ?? null,
            shippingShare: i.shipping_share ?? null,
            discountShare: i.discount_share ?? null,
          })
          .returning({ id: schema.purchaseItems.id })
          .get();
        itemMap.set(i.ref, ir.id);
      }
    }
    const taken = new Set(
      tx
        .select({ code: schema.spools.code })
        .from(schema.spools)
        .all()
        .map((s) => s.code),
    );
    // The prints of the file, by their ref in it. A print is written when the first of its events is written (lazily), so a
    // spool that is left out does not leave a print behind.
    const printDefs = new Map(data.prints.map((p) => [p.ref, p] as const));
    const printIdOf = new Map<number, number>();
    const printFor = (e: { print_ref?: number | null; note?: string | null }): number => {
      const ref = e.print_ref ?? null;
      const def = ref === null ? undefined : printDefs.get(ref);
      if (ref !== null && def) {
        const known = printIdOf.get(ref);
        if (known !== undefined) return known;
        // the printer by its name: a name that no printer profile has here is none
        const printerRow = def.printer
          ? tx
              .select({ id: schema.printerProfiles.id })
              .from(schema.printerProfiles)
              .where(eq(schema.printerProfiles.name, def.printer))
              .get()
          : undefined;
        const id = createPrint(tx, {
          name: def.name ?? "",
          note: def.note ?? null,
          failed: def.failed,
          ...importedFacts({ failed: def.failed, wasteG: def.waste_g, failReason: def.fail_reason }),
          project: importedProject(def.project),
          // no total to check against: the print's events are written after it (see importedFacts)
          totalG: Number.POSITIVE_INFINITY,
          // a file that names no printer key gets the default (the only printer); a file that says null keeps none
          printerProfileId: def.printer === undefined ? undefined : (printerRow?.id ?? null),
        });
        printIdOf.set(ref, id);
        return id;
      }
      // an event of an older export (or one whose print is not in the file): one print per event, named by its note
      return createPrint(tx, { name: e.note ?? "", note: null, failed: false });
    };
    const importedSpoolIds: number[] = [];
    for (const s of data.spools) {
      // The spools of a purchase that was left out stay out, whatever profile they belong to.
      if (s.purchase_item_ref != null && skippedItems.has(s.purchase_item_ref)) continue;
      // A spool goes in if its profile was created now, or if it belongs to a purchase item inserted now (then it attaches to
      // the existing profile of that item). A spool of an existing profile without such an item is left out.
      const newItem = s.purchase_item_ref ? itemMap.get(s.purchase_item_ref) : undefined;
      const profileId = profileMap.get(s.profile_ref) ?? (newItem !== undefined ? existingMap.get(s.profile_ref) : undefined);
      if (!profileId) continue;
      const code = taken.has(s.code) ? nextSpoolCode(tx) : s.code;
      taken.add(code);
      const sr = tx
        .insert(schema.spools)
        .values({
          code,
          profileId,
          purchaseItemId: s.purchase_item_ref ? (itemMap.get(s.purchase_item_ref) ?? null) : null,
          status: s.status,
          initialWeightG: s.initial_weight_g ?? null,
          remainingG: s.remaining_g ?? null,
          remainingOrigin: s.remaining_g == null ? null : s.remaining_origin === "measured" ? "measured" : "estimate",
          receivedAt: s.received_at ?? null,
          openedAt: s.opened_at ?? null,
          lastMeasuredAt: s.last_measured_at ?? null,
          storageMethod: s.storage_method ?? null,
          moistureState: s.moisture_state ?? null,
          notes: s.notes ?? null,
          isDemo: s.is_demo ?? false,
        })
        .returning({ id: schema.spools.id })
        .get();
      // the place: a place of the file wins over the text; a file with a history brings it, so no row is written for it
      const locationId = s.location_ref == null ? undefined : placeMap.get(s.location_ref);
      setSpoolLocation(tx, sr.id, locationId === undefined ? { text: s.location ?? null } : { locationId }, {
        source: "import",
        record: s.moves.length === 0,
        reindex: false,
        verbatim: true,
      });
      spoolProfiles.add(profileId);
      for (const m of s.moves)
        tx.insert(schema.spoolMoves)
          .values({
            spoolId: sr.id,
            fromLocationId: m.from_ref == null ? null : (placeMap.get(m.from_ref) ?? null),
            toLocationId: m.to_ref == null ? null : (placeMap.get(m.to_ref) ?? null),
            fromPath: m.from_path ?? null,
            toPath: m.to_path ?? null,
            at: m.at,
            source: schema.spoolMoves.source.enumValues.find((v) => v === m.source) ?? "import",
            actor: m.actor ?? null,
            reason: schema.spoolMoves.reason.enumValues.find((v) => v === m.reason) ?? "move",
          })
          .run();
      for (const e of s.events) {
        const printed = e.type === "print_use";
        tx.insert(schema.spoolEvents)
          .values({
            spoolId: sr.id,
            type: e.type,
            at: e.at,
            deltaG: e.delta_g ?? null,
            remainingG: e.remaining_g ?? null,
            isEstimate: e.is_estimate,
            dryTempC: e.dry_temp_c ?? null,
            dryHours: e.dry_hours ?? null,
            note: printed ? null : (e.note ?? null),
            printId: printed ? printFor(e) : null,
            // the file's stored cost is kept as it is; a file without it (an older export) leaves NULL for fillUnknownCosts
            ...(printed && e.cost_amount != null && e.cost_currency != null
              ? { costAmount: e.cost_amount, costCurrency: e.cost_currency }
              : {}),
          })
          .run();
      }
      // the drying cache is derived from the events just written (an old export has no such columns: it is not read)
      syncSpoolDrying(sr.id, tx);
      importedSpoolIds.push(sr.id);
      report.spools++;
    }
    // the imported spools have their prices now: their prints take the price in force, and only the unknown costs are filled
    // (an export before the stored cost has no cost keys, so every imported print_use starts unknown)
    fillUnknownCosts(tx, importedSpoolIds);
    for (const id of new Set([...profileMap.values(), ...spoolProfiles])) reindexProfile(id, tx);
    audit(
      "system",
      null,
      "json-import",
      stored("audit.import.json", { created: report.created, purchases: report.purchases, spools: report.spools }),
      tx,
    );
  });
  return report;
}
