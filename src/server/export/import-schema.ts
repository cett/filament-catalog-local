import { z } from "zod";
import { SPOOL_STATUSES } from "@/lib/fields";
import { EXPORT_FORMAT, EXPORT_VERSION } from "./json-export";

export const exportFileSchema = z.object({
  format: z.literal(EXPORT_FORMAT),
  version: z.literal(EXPORT_VERSION),
  // The prints (optional: an export before them has none; its print_use events then carry the name in `note`, see the importer).
  prints: z
    .array(
      z.object({
        ref: z.number(),
        name: z.string().nullish(),
        note: z.string().nullish(),
        failed: z.boolean().default(false),
        // optional keys; a reason is any string here: an unknown one is dropped by the importer, it does not refuse the file
        waste_g: z.number().nullish(),
        fail_reason: z.string().nullish(),
        // a project over the length limit is dropped by the importer, it does not refuse the file either
        project: z.string().nullish(),
        // the printer's name (an optional key: the printer profile it names must be in the file or already there; unknown is none)
        printer: z.string().nullish(),
      }),
    )
    .default([]),
  // The dryers (optional). Loose on purpose, like the places: the importer checks each row with the rules of the dryer list.
  dryers: z
    .array(
      z.object({
        // any value, or none: a key a row leaves out must not refuse the file
        name: z.unknown().optional(),
        min_c: z.unknown().optional(),
        max_c: z.unknown().optional(),
        zones: z.unknown().optional(),
        capacity_spools: z.unknown().optional(),
        power_w: z.unknown().optional(),
        default: z.unknown().optional(),
      }),
    )
    .max(100)
    .default([]),
  // The storage places (optional). Loose on purpose: a place that breaks a rule (name, length, parent) is left out and named
  // by the importer, it does not refuse the file.
  locations: z
    .array(
      z.object({
        ref: z.number(),
        parent_ref: z.number().nullish(),
        name: z.string(),
        kind: z.string().nullish(),
        code: z.string().nullish(),
        sort_order: z.number().int().nullish(),
        notes: z.string().nullish(),
        // the printer and the dryer by name, as the prints name their printer
        printer: z.string().nullish(),
        dryer: z.string().nullish(),
      }),
    )
    .max(5000)
    .default([]),
  profiles: z
    .array(
      z.object({
        ref: z.number(),
        is_demo: z.boolean().optional(),
        fields: z.record(z.string(), z.unknown()),
        provenance: z.record(z.string(), z.object({ origin: z.string(), source_ref: z.number().nullish() })).default({}),
        technical_specs: z
          .array(
            z.object({
              key: z.string(),
              label: z.string(),
              value: z.union([z.string(), z.number()]).nullable(),
              unit: z.string().nullish(),
              test_method: z.string().nullish(),
              origin: z.string().nullish(),
              source_ref: z.number().nullish(),
            }),
          )
          .default([]),
        sources: z
          .array(
            z.object({
              ref: z.number(),
              url: z.string().nullish(),
              title: z.string().nullish(),
              source_type: z.string(),
              retrieved_at: z.string().nullish(),
              fields: z.array(z.string()).default([]),
              excerpt: z.string().nullish(),
            }),
          )
          .default([]),
        notes: z.array(z.object({ body: z.string(), noted_at: z.string() })).default([]),
        print_profiles: z
          .array(
            z.object({
              name: z.string(),
              slicer: z.string().nullish(),
              printer: z.string().nullish(),
              nozzle_diameter_mm: z.number().nullish(),
              nozzle_material: z.string().nullish(),
              version: z.string().nullish(),
              settings: z.record(z.string(), z.union([z.string(), z.number()])).default({}),
              origin: z.string().default("own"),
              notes: z.string().nullish(),
            }),
          )
          .default([]),
      }),
    )
    .max(5000),
  purchases: z
    .array(
      z.object({
        ref: z.number(),
        is_demo: z.boolean().optional(),
        purchased_at: z.string().nullish(),
        seller: z.string().nullish(),
        // optional: an export of the older shape has no shop address
        seller_url: z.string().nullish(),
        order_reference: z.string().nullish(),
        currency: z.string().default("HUF"),
        shipping_total: z.number().nullish(),
        discount_total: z.number().nullish(),
        order_total: z.number().nullish(),
        source_kind: z.string().default("manual"),
        source_reference: z.string().nullish(),
        notes: z.string().nullish(),
        items: z.array(
          z.object({
            ref: z.number(),
            profile_ref: z.number(),
            variant: z.string().nullish(),
            quantity: z.number().int().min(1),
            unit_price: z.number().nullish(),
            shipping_share: z.number().nullish(),
            discount_share: z.number().nullish(),
          }),
        ),
      }),
    )
    .default([]),
  spools: z
    .array(
      z.object({
        code: z.string(),
        profile_ref: z.number(),
        purchase_item_ref: z.number().nullish(),
        is_demo: z.boolean().optional(),
        status: z.enum(SPOOL_STATUSES),
        initial_weight_g: z.number().nullish(),
        remaining_g: z.number().nullish(),
        remaining_origin: z.string().nullish(),
        received_at: z.string().nullish(),
        opened_at: z.string().nullish(),
        last_measured_at: z.string().nullish(),
        location: z.string().nullish(),
        location_ref: z.number().nullish(),
        // the history of the spool's place (optional); source and reason are any string, an unknown one gets the default
        moves: z
          .array(
            z.object({
              at: z.string(),
              from_ref: z.number().nullish(),
              to_ref: z.number().nullish(),
              from_path: z.string().nullish(),
              to_path: z.string().nullish(),
              source: z.string().nullish(),
              actor: z.string().nullish(),
              reason: z.string().nullish(),
            }),
          )
          .default([]),
        storage_method: z.string().nullish(),
        moisture_state: z.string().nullish(),
        notes: z.string().nullish(),
        events: z
          .array(
            z
              .object({
                type: z.string(),
                at: z.string(),
                delta_g: z.number().nullish(),
                remaining_g: z.number().nullish(),
                is_estimate: z.boolean().default(false),
                dry_temp_c: z.number().nullish(),
                dry_hours: z.number().nullish(),
                note: z.string().nullish(),
                print_ref: z.number().nullish(),
                // the stored material cost of a print_use event: an optional pair, both or neither. The currency is the
                // purchase's own, as the purchase import reads it: any code, not only the system currency, so a restore never drops it
                cost_amount: z.number().finite().nonnegative().nullish(),
                cost_currency: z.string().nullish(),
              })
              .refine((e) => (e.cost_amount == null) === (e.cost_currency == null), {
                message: "cost_amount and cost_currency come together",
                path: ["cost_currency"],
              }),
          )
          .default([]),
      }),
    )
    .default([]),
});
