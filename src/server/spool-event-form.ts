import { z } from "zod";
import { AppError } from "@/i18n/errors";
import { formPositiveInt, formString } from "./form-data";
import type { SpoolEventChange } from "./stock";

// The readers and the transport of a spool event change between the form, the summary and the apply step. NOT a "use server"
// module (the actions import it, and the summary page reads the same text), so nothing here becomes a public endpoint.

/** The event form as the text the user typed: the same fields for a new and for an edited event. */
const rawEventInput = z.object({
  type: z.string(),
  at: z.string(),
  remainingG: z.string(),
  usedG: z.string(),
  isEstimate: z.string(),
  dryTempC: z.string(),
  dryHours: z.string(),
  newStatus: z.string(),
  note: z.string(),
});
/** The `type` is checked later, by the same schema that checks a new event (`spoolEventInput`), so a bad value reports the usual error. */
export type RawEventInput = Omit<z.infer<typeof rawEventInput>, "type"> & { type: "measure" };

/** Reads the event fields of the add and the edit form (the date defaults to today only for a new event, see the callers). */
export function readEventInput(fd: FormData, fallbackAt: string): RawEventInput {
  const s = (k: string) => formString(fd, k);
  return {
    type: s("type") as "measure",
    at: s("at") || fallbackAt,
    remainingG: s("remainingG"),
    usedG: s("usedG"),
    isEstimate: s("isEstimate"),
    dryTempC: s("dryTempC"),
    dryHours: s("dryHours"),
    newStatus: s("newStatus"),
    note: s("note"),
  };
}

const changeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("edit"), eventId: z.number().int().positive(), input: rawEventInput }),
  z.object({ kind: z.literal("delete"), eventId: z.number().int().positive() }),
  z.object({ kind: z.literal("add"), input: rawEventInput }),
]);

/** What the summary carries back to the apply step: the change as JSON text (the server recomputes the plan from it). */
export function changeText(change: SpoolEventChange): string {
  return JSON.stringify(change);
}

/**
 * The change out of its JSON text. The text comes from a hidden field or a URL, so it is validated like any input: anything
 * that is not exactly a change is refused with the "review the summary again" error (a tampered or stale link).
 */
export function parseChange(text: string): SpoolEventChange {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new AppError("stock.error.planChanged");
  }
  const r = changeSchema.safeParse(json);
  if (!r.success) throw new AppError("stock.error.planChanged");
  return r.data as SpoolEventChange;
}

/** The change a form posts: `kind` says which (edit and delete name the stored event, add is the new-event form). */
export function readChangeForm(fd: FormData, fallbackAt: string): SpoolEventChange {
  const kind = formString(fd, "kind");
  if (kind === "delete") return { kind, eventId: formPositiveInt(fd, "eventId") };
  if (kind === "edit") return { kind, eventId: formPositiveInt(fd, "eventId"), input: readEventInput(fd, fallbackAt) };
  return { kind: "add", input: readEventInput(fd, fallbackAt) };
}

/** Where a back-dated new event is summarised: nothing is written on the way there, the plan is computed when the page opens. */
export function eventReviewUrl(profileId: number, spoolId: number, change: SpoolEventChange, returnTo: string): string {
  const q = new URLSearchParams({ spool: String(spoolId), change: changeText(change) });
  if (returnTo) q.set("returnTo", returnTo);
  return `/filaments/${profileId}/event-review?${q.toString()}`;
}
