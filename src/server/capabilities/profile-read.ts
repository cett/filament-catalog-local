import { z } from "zod";
import { AppError } from "@/i18n/errors";
import { FIELDS, camelToSnake } from "@/lib/fields";
import { getLowStockG } from "../app-settings";
import { filterCatalog, loadCatalog, type CatalogFilters } from "../catalog";
import { listProfileSuggestions } from "../profile-suggestions";
import { getProfileFull } from "../profiles";
import { pageInput, pageOf } from "./read-page";
import { defineCapability } from "./types";

// The material profiles as reads: the catalogue list with the filters and sorts of the catalogue page, one profile the way its page
// shows it, and the values the profile forms offer for a text field. The list and the detail are the pages' own domain functions
// (loadCatalog and filterCatalog, getProfileFull); this file cuts a window and names the fields. A read writes nothing.

const SORTS = ["relevance", "updated", "name", "material", "color", "stock_desc", "stock_asc", "purchased", "nozzle"] as const;
const STATUSES = ["sealed", "open", "empty", "discarded", "none", "low"] as const;
const yesNo = z.enum(["yes", "no"]);
const degrees = z.number().min(-50).max(1000);

/** The fields of the profile form that offer earlier values: the names a client may ask for in profile_field_values. */
const SUGGEST_FIELDS = FIELDS.filter((f) => f.suggest).map((f) => camelToSnake(f.key)) as [string, ...string[]];

export const profileReadCapabilities = [
  defineCapability({
    name: "profile_list",
    description:
      "The material profiles of the catalogue with their stock, like the catalogue page: the profile's main fields, the number of " +
      "spools per status, the stock in grams, the last purchase date and the sellers. Filter by a search text, maker, material " +
      "family, colour, diameter, spool status (sealed, open, empty, discarded, none or low), seller, location, effect, tags, a " +
      "temperature fit, or hide the demo profiles. sort is updated (default; relevance when q is given), name, material, color, " +
      "stock_desc, stock_asc, purchased or nozzle. limit is 1 to 200 (default 50), offset the rows to skip; the answer carries " +
      "the total and has_more. Writes nothing.",
    kind: "read",
    actions: [],
    input: z.object({
      q: z.string().optional().describe("a search text over the profile's names, case and accent blind"),
      manufacturer: z.string().optional(),
      family: z.string().optional().describe("a material family, e.g. PLA"),
      color: z.string().optional(),
      diameter: z.string().optional().describe("the filament diameter in mm, e.g. 1.75"),
      status: z.enum(STATUSES).optional().describe("profiles that have a spool in this status; none: no spool at all; low: running low"),
      seller: z.string().optional(),
      location: z.string().optional(),
      effect: z.string().optional(),
      tags: z.string().optional().describe("one tag, or several separated by commas; the profile must carry all of them"),
      nozzle_min: degrees.optional().describe("the nozzle temperature range contains this temperature, degrees Celsius"),
      bed_max: degrees.optional().describe("the bed temperature is at most this, degrees Celsius"),
      dry_max: degrees.optional().describe("the drying temperature is at most this, degrees Celsius"),
      chamber: yesNo.optional().describe("needs a heated chamber"),
      abrasive: yesNo.optional(),
      hide_demo: z.boolean().optional().describe("true: leave the demo profiles out"),
      sort: z.enum(SORTS).optional(),
      ...pageInput,
    }),
    run: (a) => {
      const filters: CatalogFilters = {
        q: a.q,
        manufacturer: a.manufacturer,
        family: a.family,
        color: a.color,
        diameter: a.diameter,
        status: a.status,
        seller: a.seller,
        location: a.location,
        effect: a.effect,
        tags: a.tags,
        nozzleMin: a.nozzle_min === undefined ? undefined : String(a.nozzle_min),
        bedMax: a.bed_max === undefined ? undefined : String(a.bed_max),
        dryMax: a.dry_max === undefined ? undefined : String(a.dry_max),
        chamber: a.chamber,
        abrasive: a.abrasive,
        demo: a.hide_demo ? "hide" : undefined,
        sort: a.sort,
      };
      const rows = filterCatalog(loadCatalog(), filters, getLowStockG());
      return pageOf(rows, a, (r) => ({
        id: r.profile.id,
        manufacturer: r.profile.manufacturer,
        brand: r.profile.brand,
        productName: r.profile.productName,
        sku: r.profile.sku,
        materialFamily: r.profile.materialFamily,
        colorName: r.profile.colorName,
        colorHex: r.profile.colorHex,
        diameterMm: r.profile.diameterMm,
        isDemo: r.profile.isDemo,
        spoolCounts: r.counts,
        activeCount: r.activeCount,
        stockG: r.stockG,
        unknownStockCount: r.unknownStockCount,
        hasEstimate: r.hasEstimate,
        lastPurchasedAt: r.lastPurchasedAt,
        sellers: r.sellers,
      }));
    },
  }),
  defineCapability({
    name: "profile_get",
    description:
      "One material profile the way its page shows it: every field of the profile form by its snake_case name (fields) with the " +
      "origin of each filled one (origins), the technical data, the sources, the notes, the print profiles, the documents (name, " +
      "kind, type and size, not the file), the spools (code and status; a spool is named by its code), the purchases it appears in, and the last 30 events of its " +
      "change log. An unknown id is not_found. Writes nothing.",
    kind: "read",
    actions: [],
    input: z.object({ profile_id: z.number().int().positive() }),
    run: (a) => {
      const full = getProfileFull(a.profile_id);
      if (!full) throw new AppError("profile.error.notFound");
      const p = full.profile as unknown as Record<string, unknown>;
      return {
        id: full.profile.id,
        isDemo: full.profile.isDemo,
        createdAt: full.profile.createdAt,
        updatedAt: full.profile.updatedAt,
        fields: Object.fromEntries(FIELDS.map((f) => [camelToSnake(f.key), p[f.key] ?? null])),
        origins: Object.fromEntries(
          FIELDS.filter((f) => full.provenance[f.key]).map((f) => [camelToSnake(f.key), full.provenance[f.key]!.origin]),
        ),
        specs: full.specs.map((s) => ({
          id: s.id,
          key: s.key,
          label: s.label,
          valueNum: s.valueNum,
          valueText: s.valueText,
          unit: s.unit,
          testMethod: s.testMethod,
          origin: s.origin,
        })),
        sources: full.sources.map((s) => ({
          id: s.id,
          url: s.url,
          title: s.title,
          sourceType: s.sourceType,
          retrievedAt: s.retrievedAt,
          fields: s.fields,
          excerpt: s.excerpt,
        })),
        notes: full.notes.map((n) => ({ id: n.id, body: n.body, notedAt: n.notedAt })),
        printProfiles: full.printProfiles.map((x) => ({
          id: x.id,
          name: x.name,
          slicer: x.slicer,
          printer: x.printer,
          nozzleDiameterMm: x.nozzleDiameterMm,
          nozzleMaterial: x.nozzleMaterial,
          version: x.version,
          settings: x.settings,
        })),
        documents: full.documents.map((d) => ({
          id: d.id,
          kind: d.kind,
          name: d.originalName,
          mime: d.mime,
          sizeBytes: d.sizeBytes,
          createdAt: d.createdAt,
        })),
        // A spool is named by its code only, like in every other read and in the writers: its database id is not given out.
        spools: full.spools.map((s) => ({ code: s.code, status: s.status })),
        purchases: full.purchases.map((x) => ({ id: x.id, purchasedAt: x.purchasedAt, seller: x.seller })),
        auditTrail: full.auditTrail.map((e) => ({
          id: e.id,
          at: e.at,
          source: e.source,
          actor: e.actor,
          action: e.action,
          summary: e.summary,
        })),
      };
    },
  }),
  defineCapability({
    name: "profile_field_values",
    description:
      "The values the profile forms offer for a text field: what the owner's own profiles already hold (demo profiles left out), the " +
      "most used first, spellings that differ only in case or at the ends counted as one. At most 100 values per field exist. " +
      "field is the snake_case name of the field, e.g. manufacturer or color_name. limit is 1 to 200 (default 50), offset the rows " +
      "to skip; the answer carries the total and has_more. Writes nothing.",
    kind: "read",
    actions: [],
    input: z.object({
      field: z.enum(SUGGEST_FIELDS).describe("the field whose earlier values are wanted"),
      ...pageInput,
    }),
    run: (a) => {
      const key = FIELDS.find((f) => camelToSnake(f.key) === a.field)!.key;
      return pageOf(listProfileSuggestions()[key] ?? [], a, (v) => v);
    },
  }),
];
