import { asc } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import { DEFAULT_LOCALE, tFor, type TFn } from "@/i18n/core";
import { FIELDS, ORIGINS, camelToSnake } from "@/lib/fields";

export const EXPORT_FORMAT = "filament-catalog-export";
export const EXPORT_VERSION = 1;

const UNITS: Record<string, string> = Object.fromEntries(FIELDS.filter((f) => f.unit).map((f) => [camelToSnake(f.key), f.unit as string]));

/**
 * Teljes JSON export: profilok forrásokkal, mezőszintű eredettel, egységekkel; vásárlások; tekercsek eseményekkel.
 * `t`: a `units` leíró szövegeihez (a JSON-kulcsok és a gépi azonosítók mindig angol/gépiek – a visszaolvasás nyelvfüggetlen).
 */
export function exportJson(t: TFn = tFor(DEFAULT_LOCALE)) {
  const db = getDb();
  const S = schema;
  const profiles = db.select().from(S.materialProfiles).orderBy(asc(S.materialProfiles.id)).all();
  const specs = db.select().from(S.technicalSpecs).all();
  const sources = db.select().from(S.sources).all();
  const prov = db.select().from(S.fieldProvenance).all();
  const notes = db.select().from(S.notes).all();
  const pps = db.select().from(S.printProfiles).all();
  const purchases = db.select().from(S.purchases).orderBy(asc(S.purchases.id)).all();
  const items = db.select().from(S.purchaseItems).all();
  const spools = db.select().from(S.spools).orderBy(asc(S.spools.id)).all();
  const events = db.select().from(S.spoolEvents).orderBy(asc(S.spoolEvents.id)).all();
  const printRows = db.select().from(S.prints).orderBy(asc(S.prints.id)).all();
  const printNameOf = new Map(printRows.map((p) => [p.id, p.name] as const));
  const printerNameOf = new Map(
    db
      .select({ id: S.printerProfiles.id, name: S.printerProfiles.name })
      .from(S.printerProfiles)
      .all()
      .map((p) => [p.id, p.name?.trim() ? p.name : null] as const),
  );

  const places = db.select().from(S.locations).orderBy(asc(S.locations.id)).all();
  const dryerRows = db.select().from(S.dryerProfiles).orderBy(asc(S.dryerProfiles.id)).all();
  const dryerNameOf = new Map(dryerRows.map((d) => [d.id, d.name?.trim() ? d.name : null] as const));
  const movesOf = new Map<number, (typeof S.spoolMoves.$inferSelect)[]>();
  for (const m of db.select().from(S.spoolMoves).orderBy(asc(S.spoolMoves.id)).all()) {
    const list = movesOf.get(m.spoolId) ?? [];
    list.push(m);
    movesOf.set(m.spoolId, list);
  }

  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    exported_at: new Date().toISOString(),
    // the prints of the print_use events (an optional key: the format of version 1 only grew it, see import-schema)
    prints: printRows.map((p) => ({
      ref: p.id,
      name: p.name,
      note: p.note,
      failed: p.failed,
      // written only when filled, so a file of prints without them reads as it did
      ...(p.wasteG === null ? {} : { waste_g: p.wasteG }),
      ...(p.failReason === null ? {} : { fail_reason: p.failReason }),
      ...(p.project === null ? {} : { project: p.project }),
      // the printer by its name (not its id); a printer with no name exports as none
      printer: p.printerProfileId == null ? null : (printerNameOf.get(p.printerProfileId) ?? null),
    })),
    // the dryers (an optional key): the places below name theirs, so a file carries both
    ...(dryerRows.length === 0
      ? {}
      : {
          dryers: dryerRows.map((d) => ({
            name: d.name,
            min_c: d.minC,
            max_c: d.maxC,
            zones: d.zones,
            capacity_spools: d.capacitySpools,
            power_w: d.powerW,
            default: d.active,
          })),
        }),
    // the storage places (optional keys, written only when there is something: locations here, location_ref and moves per spool)
    ...(places.length === 0
      ? {}
      : {
          locations: places.map((l) => ({
            ref: l.id,
            parent_ref: l.parentId,
            name: l.name,
            kind: l.kind,
            code: l.code,
            sort_order: l.sortOrder,
            notes: l.notes,
            printer: l.printerProfileId == null ? null : (printerNameOf.get(l.printerProfileId) ?? null),
            dryer: l.dryerProfileId == null ? null : (dryerNameOf.get(l.dryerProfileId) ?? null),
          })),
        }),
    units: {
      ...UNITS,
      remaining_g: "g",
      initial_weight_g: "g",
      unit_price: t("export.unit.purchaseCurrency"),
      dry_temp_c: "°C",
      dry_hours: "h",
    } as Record<string, string>,
    origins: ORIGINS,
    profiles: profiles.map((p) => ({
      ref: p.id,
      is_demo: p.isDemo,
      created_at: p.createdAt,
      updated_at: p.updatedAt,
      fields: Object.fromEntries(FIELDS.map((f) => [camelToSnake(f.key), (p as Record<string, unknown>)[f.key] ?? null])),
      provenance: Object.fromEntries(
        prov.filter((r) => r.profileId === p.id).map((r) => [camelToSnake(r.field), { origin: r.origin, source_ref: r.sourceId }]),
      ),
      technical_specs: specs
        .filter((s) => s.profileId === p.id)
        .map((s) => ({
          key: s.key,
          label: s.label,
          value: s.valueNum ?? s.valueText,
          unit: s.unit,
          test_method: s.testMethod,
          origin: s.origin,
          source_ref: s.sourceId,
        })),
      sources: sources
        .filter((s) => s.profileId === p.id)
        .map((s) => ({
          ref: s.id,
          url: s.url,
          title: s.title,
          source_type: s.sourceType,
          retrieved_at: s.retrievedAt,
          fields: s.fields,
          excerpt: s.excerpt,
        })),
      notes: notes.filter((n) => n.profileId === p.id).map((n) => ({ body: n.body, noted_at: n.notedAt })),
      print_profiles: pps
        .filter((x) => x.profileId === p.id)
        .map((x) => ({
          name: x.name,
          slicer: x.slicer,
          printer: x.printer,
          nozzle_diameter_mm: x.nozzleDiameterMm,
          nozzle_material: x.nozzleMaterial,
          version: x.version,
          settings: x.settings,
          origin: x.origin,
          notes: x.notes,
        })),
    })),
    purchases: purchases.map((pu) => ({
      ref: pu.id,
      is_demo: pu.isDemo,
      purchased_at: pu.purchasedAt,
      seller: pu.seller,
      seller_url: pu.sellerUrl,
      order_reference: pu.orderReference,
      currency: pu.currency,
      shipping_total: pu.shippingTotal,
      discount_total: pu.discountTotal,
      order_total: pu.orderTotal,
      source_kind: pu.sourceKind,
      source_reference: pu.sourceReference,
      notes: pu.notes,
      items: items
        .filter((i) => i.purchaseId === pu.id)
        .map((i) => ({
          ref: i.id,
          profile_ref: i.profileId,
          variant: i.variant,
          quantity: i.quantity,
          unit_price: i.unitPrice,
          shipping_share: i.shippingShare,
          discount_share: i.discountShare,
        })),
    })),
    spools: spools.map((s) => ({
      code: s.code,
      profile_ref: s.profileId,
      purchase_item_ref: s.purchaseItemId,
      is_demo: s.isDemo,
      status: s.status,
      initial_weight_g: s.initialWeightG,
      remaining_g: s.remainingG,
      remaining_origin: s.remainingOrigin,
      received_at: s.receivedAt,
      opened_at: s.openedAt,
      last_measured_at: s.lastMeasuredAt,
      location: s.location,
      ...(s.locationId === null ? {} : { location_ref: s.locationId }),
      ...(movesOf.has(s.id)
        ? {
            moves: movesOf.get(s.id)!.map((m) => ({
              at: m.at,
              from_ref: m.fromLocationId,
              to_ref: m.toLocationId,
              from_path: m.fromPath,
              to_path: m.toPath,
              source: m.source,
              actor: m.actor,
              reason: m.reason,
            })),
          }
        : {}),
      storage_method: s.storageMethod,
      moisture_state: s.moistureState,
      notes: s.notes,
      events: events
        .filter((e) => e.spoolId === s.id)
        .map((e) => ({
          type: e.type,
          at: e.at,
          delta_g: e.deltaG,
          remaining_g: e.remainingG,
          is_estimate: e.isEstimate,
          dry_temp_c: e.dryTempC,
          dry_hours: e.dryHours,
          // a print_use event keeps its print's name in `note` too, so an older reader still sees it; `print_ref` names the print
          note: e.type === "print_use" ? (printNameOf.get(e.printId ?? -1) ?? e.note) : e.note,
          print_ref: e.printId ?? null,
          // the stored material cost, exact as stored; only a print_use event has one, the other types keep the old shape
          ...(e.type === "print_use" ? { cost_amount: e.costAmount, cost_currency: e.costCurrency } : {}),
        })),
    })),
  };
}
