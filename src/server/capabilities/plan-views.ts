import { inArray } from "drizzle-orm";
import { getDb, schema } from "@/db/client";
import type { PurchasePlan } from "../stock/purchase-update";
import type { PrintCostRecalc } from "../stock/print-recalc";

// The plans of the purchase replacement and of the print cost recalculation, as an agent sees them. The domain plans name a spool by
// its database id (the apply step and the fingerprint need it), and that id must not leave the server: an agent names a spool by its
// CODE. The views here are the plans with the ids replaced by codes. The fingerprint is computed from the internal plan before the
// view is made, so the apply step is unaffected. The keys other than the ids stay as they were (append-only for a reader).

/**
 * The purchase plan without the database id of any spool: the lists of spools keep their code and the rest of their fields. The
 * fields OF THOSE TWO LISTS are named one by one (not "everything but id"), so a field that a later change adds to a spool entry is not
 * shown by default. The top level is `...plan`: a field added to the plan itself IS shown, so a new top-level field must be checked
 * for an id (tests/mcp-no-spool-id.test.ts sweeps the preview over a plan that deletes and moves spools).
 */
export function purchasePlanView(plan: PurchasePlan) {
  return {
    ...plan,
    spoolsToDelete: plan.spoolsToDelete.map((s) => ({ code: s.code, itemId: s.itemId })),
    spoolsToMove: plan.spoolsToMove.map((s) => ({
      code: s.code,
      fromProfileId: s.fromProfileId,
      toProfileId: s.toProfileId,
      initialWeightG: s.initialWeightG,
    })),
  };
}

/** The code of each given spool id (one query), for a view that must say which spool a line is about. */
function codesOf(ids: readonly number[]): Map<number, string> {
  if (ids.length === 0) return new Map();
  const rows = getDb()
    .select({ id: schema.spools.id, code: schema.spools.code })
    .from(schema.spools)
    .where(inArray(schema.spools.id, [...new Set(ids)]))
    .all();
  return new Map(rows.map((r) => [r.id, r.code]));
}

/** The cost recalculation without the database id of any spool: each line names its spool by `spoolCode`. */
export function printRecalcView(plan: PrintCostRecalc) {
  const codes = codesOf(plan.lines.map((l) => l.spoolId));
  return {
    ...plan,
    lines: plan.lines.map(({ spoolId, ...rest }) => ({ ...rest, spoolCode: codes.get(spoolId) ?? null })),
  };
}
