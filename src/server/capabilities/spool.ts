import { z, ZodError } from "zod";
import { AppError } from "@/i18n/errors";
import { SPOOL_EVENT_TYPES, SPOOL_STATUSES } from "@/lib/fields";
import { todayIso } from "@/lib/format";
import {
  addSpool,
  applySpoolEventChange,
  deleteSpool,
  patchSpool,
  planSpoolEventChange,
  recordSpoolEvent,
  spoolIdByCode,
  type SpoolEventChange,
  type SpoolEventPlan,
} from "../stock";
import { dryAtPlace, recordDryBatch } from "../stock/dry-at-place";
import { FAIL_REASONS } from "../stock/print-waste";
import { spoolStatesOf } from "./spool-read";
import { spoolDeleteText } from "./confirm-text";
import { locationIdInput, refuseTwoPlaces } from "./place-input";
import { defineCapability } from "./types";

// The spool and its events. The spool is named by its CODE (`FC-0001`, what the app shows), never by the database id. The
// field names are snake_case; each entry maps them to the domain function's own names and the domain function does the checking
// (ranges, dates, the status rules), so a bad value comes back as the same error the form gives.

const spoolCode = z.string().min(1).describe("the spool code, for example FC-0001");

/** The stored fields of a spool. Everything is optional: an absent field is an empty one, as on the form. */
const spoolFields = {
  status: z.enum(SPOOL_STATUSES).optional(),
  initial_weight_g: z.number().nullable().optional().describe("weight of the full spool in grams, with the filament only"),
  remaining_g: z.number().nullable().optional(),
  remaining_origin: z.enum(["measured", "estimate"]).nullable().optional(),
  received_at: z.string().nullable().optional().describe("a date, YYYY-MM-DD"),
  opened_at: z.string().nullable().optional().describe("a date, YYYY-MM-DD"),
  location: z.string().nullable().optional(),
  location_id: locationIdInput,
  storage_method: z.string().nullable().optional(),
  moisture_state: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
};
type SpoolFields = { [K in keyof typeof spoolFields]?: z.output<(typeof spoolFields)[K]> };

/**
 * The same fields for a partial update. A text is never empty here: "" would be read as "clear it" by the domain, and clearing is
 * what null says, so the empty text is refused instead of guessed. status is not nullable.
 */
const text = () => z.string().trim().min(1).nullable().optional();
const patchFields = {
  ...spoolFields,
  received_at: text().describe("a date, YYYY-MM-DD"),
  opened_at: text().describe("a date, YYYY-MM-DD"),
  location: text(),
  storage_method: text(),
  moisture_state: text(),
  notes: text(),
};

const spoolInputOf = (a: SpoolFields) => ({
  status: a.status,
  initialWeightG: a.initial_weight_g,
  remainingG: a.remaining_g,
  remainingOrigin: a.remaining_origin,
  receivedAt: a.received_at,
  openedAt: a.opened_at,
  location: a.location,
  locationId: a.location_id,
  storageMethod: a.storage_method,
  moistureState: a.moisture_state,
  notes: a.notes,
});

/** The fields of one event, flat (so a preview can be a GET). Which of them a type needs is the domain's rule. */
const eventFields = {
  type: z.enum(SPOOL_EVENT_TYPES).describe("measure needs remaining_g, print_use needs used_g and note, status needs new_status"),
  at: z.string().optional().describe("a date or date-time; a new event defaults to today, an edit must give it"),
  remaining_g: z.number().nullable().optional(),
  used_g: z.number().nullable().optional(),
  is_estimate: z.boolean().optional(),
  dry_temp_c: z.number().nullable().optional(),
  dry_hours: z.number().nullable().optional(),
  new_status: z.enum(SPOOL_STATUSES).nullable().optional(),
  note: z.string().nullable().optional().describe("for a print_use event: the name of the print"),
  print_note: z.string().nullable().optional(),
  print_failed: z.boolean().optional(),
  print_waste_g: z
    .number()
    .nullable()
    .optional()
    .describe("a new successful print only: grams of used_g that went to waste, at most used_g"),
  print_fail_reason: z.enum(FAIL_REASONS).nullable().optional().describe("a new failed print only: why it failed"),
  print_project: z.string().nullable().optional().describe("a new print only: the project it belongs to, at most 200 characters"),
};
type EventFields = { [K in keyof typeof eventFields]?: z.output<(typeof eventFields)[K]> };

const eventInputOf = (a: EventFields, at: string) => ({
  type: a.type ?? "note",
  at,
  remainingG: a.remaining_g,
  usedG: a.used_g,
  isEstimate: a.is_estimate,
  dryTempC: a.dry_temp_c,
  dryHours: a.dry_hours,
  newStatus: a.new_status,
  note: a.note,
  printNote: a.print_note,
  printFailed: a.print_failed,
  printWasteG: a.print_waste_g,
  printFailReason: a.print_fail_reason,
  printProject: a.print_project,
});

/** A change to a stored list of events: add, edit or delete one. Flat on purpose: edit and delete take `event_id`. */
const changeFields = {
  spool_code: spoolCode,
  change: z.enum(["add", "edit", "delete"]).describe("what to do with the event list"),
  event_id: z.number().int().positive().optional().describe("edit and delete: the event to change"),
  ...eventFields,
  type: eventFields.type.optional(),
};

const changeOf = (a: { change: "add" | "edit" | "delete"; event_id?: number } & EventFields): SpoolEventChange => {
  if (a.change === "add") return { kind: "add", input: eventInputOf(a, a.at ?? todayIso()) };
  if (a.event_id === undefined) throw new AppError("error.invalidId");
  if (a.change === "delete") return { kind: "delete", eventId: a.event_id };
  // an edit never defaults the date (that would silently re-date the event to today): a missing one reaches the domain as an
  // empty text, which its date rule refuses
  return { kind: "edit", eventId: a.event_id, input: eventInputOf(a, a.at ?? "") };
};

/**
 * The plan of an event change as an agent sees it. The domain plan names its spool by the database id (the form and the fingerprint
 * need it), and that id must not leave the server: `spool` becomes the spool as spool_get shows it, which carries the code. The event
 * ids stay (edit and delete are asked by them) and so does the fingerprint (the server computed it from the internal plan).
 */
const planView = (plan: SpoolEventPlan) => ({ ...plan, spool: spoolStatesOf([plan.spool.id])[0] });

export const spoolCapabilities = [
  defineCapability({
    name: "spool_add",
    description:
      "Add a spool of an existing material profile to the stock; a field left out is empty. Returns the new state of the spool " +
      "(its code is how you name it from now on).",
    kind: "write",
    actions: ["addSpoolAction"],
    clientRef: true,
    input: z.object({ profile_id: z.number().int().positive(), ...spoolFields }),
    run: (a) => {
      const { profile_id: profileId, ...fields } = a;
      refuseTwoPlaces(fields);
      // the database id of the new spool stays on the server: the answer is the state spool_get shows, which names it by its code
      const { id } = addSpool(profileId, spoolInputOf(fields));
      return spoolStatesOf([id])[0];
    },
  }),
  defineCapability({
    name: "spool_update",
    description:
      "Change fields of a spool, by its code. Only the fields you send change: a field you leave out keeps its value, null clears " +
      "it (status cannot be cleared) and an empty text is refused. A new remaining_g without remaining_origin is an estimate. " +
      "Send at least one field. Returns the new state of the spool.",
    kind: "write",
    actions: ["updateSpoolAction"],
    // the same patch twice leaves the same spool, so no client_ref is needed
    idempotent: true,
    input: z.object({ spool_code: spoolCode, ...patchFields }),
    run: (a) => {
      const { spool_code: code, ...fields } = a;
      refuseTwoPlaces(fields);
      const id = spoolIdByCode(code);
      const patch = spoolInputOf(fields);
      // a call that changes nothing is a mistake of the caller (a misspelt field is refused already), not a silent success
      if (Object.values(patch).every((v) => v === undefined))
        throw new ZodError([{ code: "custom", path: [], message: "Send at least one field to change." }]);
      patchSpool(id, patch);
      return spoolStatesOf([id])[0];
    },
  }),
  defineCapability({
    name: "spool_delete",
    description: "Delete a spool and all of its events. This cannot be undone.",
    kind: "destructive",
    actions: ["deleteSpoolAction"],
    idempotent: true,
    input: z.object({ spool_code: spoolCode }),
    confirmText: spoolDeleteText,
    run: (a) => deleteSpool(spoolIdByCode(a.spool_code)),
  }),
  defineCapability({
    name: "spool_event_add",
    description:
      "Record an event on a spool (measure, dry, print_use, status or note). An event dated before a stored one is not written: " +
      "the answer is a review plan, to be applied with spool_event_apply and the plan's fingerprint.",
    kind: "write",
    actions: ["addSpoolEventAction", "slotUsedUpAction"],
    clientRef: true,
    input: z.object({ spool_code: spoolCode, ...eventFields }),
    run: (a) => {
      const id = spoolIdByCode(a.spool_code);
      const recorded = recordSpoolEvent(id, eventInputOf(a, a.at ?? todayIso()));
      // append-only: the old keys stay, `spool` is the state after the call (for a review plan nothing was written, so it is the
      // unchanged state); the plan of a review names its spool by the code, not by the id
      const answer = recorded.status === "review" ? { ...recorded, plan: planView(recorded.plan) } : recorded;
      return { ...answer, spool: spoolStatesOf([id])[0] };
    },
  }),
  defineCapability({
    name: "spool_dry_batch",
    description:
      "Record one drying (temperature and hours) on 1 to 50 spools at once, all or nothing: the spools named in spool_codes, or " +
      "with location_id instead every sealed and open spool in that storage place and below it (give exactly one of the two). " +
      "With location_id a temperature above the max_c of the dryer of the place (its own, else that of the place above) is " +
      "refused, and so is a place with no such spool or more than 50. An unknown code, a bad value, or a spool that already has " +
      "a later event (it needs spool_event_add and a review) refuses the whole batch and writes nothing. The spools stay where " +
      "they are. at defaults to today. Returns the new state of each spool, in the order of the codes (by code for a place).",
    kind: "write",
    actions: ["addSpoolEventAction", "dryAtPlaceAction"],
    clientRef: true,
    input: z.object({
      spool_codes: z.array(spoolCode).min(1).max(50).optional().describe("the spools that were dried together, each code once"),
      location_id: z.number().int().positive().optional().describe("instead of spool_codes: the place whose spools were dried"),
      dry_temp_c: z.number(),
      dry_hours: z.number(),
      at: z.string().optional().describe("a date or date-time; defaults to today"),
      note: z.string().nullable().optional(),
    }),
    run: (a) => {
      if ((a.spool_codes === undefined) === (a.location_id === undefined))
        throw new ZodError([{ code: "custom", path: [], message: "Give exactly one of spool_codes or location_id." }]);
      if (a.spool_codes && new Set(a.spool_codes).size !== a.spool_codes.length)
        throw new ZodError([{ code: "custom", path: ["spool_codes"], message: "Each spool code may appear only once." }]);
      const event = eventInputOf({ type: "dry", dry_temp_c: a.dry_temp_c, dry_hours: a.dry_hours, note: a.note }, a.at ?? todayIso());
      // the lines in the log are the domain's, one per spool: they make the executor skip its fallback line
      const ids = a.spool_codes ? recordDryBatch(a.spool_codes, event) : dryAtPlace(a.location_id!, null, event);
      return { spools: spoolStatesOf(ids) };
    },
  }),
  defineCapability({
    name: "spool_event_preview",
    description: "Show what adding, editing or deleting an event would change (the later events and the spool). Writes nothing.",
    kind: "read",
    actions: ["previewSpoolEventChangeAction"],
    input: z.object(changeFields),
    run: (a) => planView(planSpoolEventChange(spoolIdByCode(a.spool_code), changeOf(a))),
  }),
  defineCapability({
    name: "spool_event_apply",
    description:
      "Carry out a change that spool_event_preview showed, with the fingerprint of that plan. Refused when the data changed since, " +
      "and refused without a fingerprint of a preview. With change=delete the event is DELETED and the spool is recalculated " +
      "from the events that remain.",
    kind: "write",
    actions: ["applySpoolEventChangeAction"],
    input: z.object({ ...changeFields, fingerprint: z.string().min(1).describe("the fingerprint of the previewed plan") }),
    run: (a) => {
      const id = spoolIdByCode(a.spool_code);
      const plan = applySpoolEventChange(id, changeOf(a), a.fingerprint);
      // append-only: the plan keys stay, `spool` is the state of the spool after the change (what spool_get shows now)
      return planView(plan);
    },
  }),
];
