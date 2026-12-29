import { z, ZodError } from "zod";

// The `location_id` field of the capabilities that put spools somewhere (spool_add, spool_update and the purchase writers).

export const locationIdInput = z
  .number()
  .int()
  .positive()
  .optional()
  .describe("a storage place of the tree (see location_tree); not together with a location text");

/** A place is named one way. `location: null` beside an id is allowed: there is no text to disagree with. */
export function refuseTwoPlaces(a: { location?: string | null; location_id?: number }): void {
  if (a.location_id !== undefined && a.location != null)
    throw new ZodError([{ code: "custom", path: ["location_id"], message: "Give location_id or location, not both." }]);
}
