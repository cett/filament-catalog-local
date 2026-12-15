import { and, eq } from "drizzle-orm";
import { getDb, schema, type DBX } from "@/db/client";
import { AppError } from "@/i18n/errors";
import { audit } from "../audit";
import { storedT } from "../settings";
import { eventCost } from "./cost";

// The "recalculate from today's prices" action of a print (issue #39, slice 3). A stored print cost is frozen at the price in
// force when the print was recorded; this action re-prices every print_use line of one print at today's price, on purpose.
// The plan writes nothing; the apply step re-plans inside its transaction and refuses a plan that changed since the review.

export interface StoredCost {
  amount: number;
  currency: string;
}

export type PrintCostLineStatus = "changed" | "filled" | "same" | "kept-unknown" | "kept-no-grams";

/** One print_use line of the print: the stored cost, and the cost after the recalculation. */
export interface PrintCostLine {
  eventId: number;
  spoolId: number;
  at: string;
  grams: number | null;
  before: StoredCost | null;
  after: StoredCost | null;
  status: PrintCostLineStatus;
}

export interface PrintCostRecalc {
  printId: number;
  lines: PrintCostLine[];
  /** the print's stored total, null when a line is unknown or the currencies differ (the same rule the print page uses) */
  before: StoredCost | null;
  /** the print's total after the recalculation */
  after: StoredCost | null;
  /** lines whose stored cost is written (changed or filled) */
  changes: number;
  /** true when the recalculation would make a known total unknown (mixed currencies): then nothing is written */
  blocked: boolean;
  fingerprint: string;
}

const EPS = 1e-9;

/** The total of stored costs, the way the print page shows it: a sum in one currency, or null if one is unknown or they differ. */
function totalOf(costs: (StoredCost | null)[]): StoredCost | null {
  if (costs.length === 0) return null;
  const known = costs.filter((c): c is StoredCost => c !== null);
  if (known.length !== costs.length) return null;
  const currency = known[0].currency;
  if (known.some((c) => c.currency !== currency)) return null;
  return { amount: known.reduce((sum, c) => sum + c.amount, 0), currency };
}

function sameCost(a: StoredCost, b: StoredCost): boolean {
  return a.currency === b.currency && Math.abs(a.amount - b.amount) <= EPS;
}

/** The plan of the recalculation of one print. It reads only. */
export function planPrintCostRecalc(printId: number, db: DBX = getDb()): PrintCostRecalc {
  const rows = db
    .select({
      id: schema.spoolEvents.id,
      spoolId: schema.spoolEvents.spoolId,
      at: schema.spoolEvents.at,
      deltaG: schema.spoolEvents.deltaG,
      costAmount: schema.spoolEvents.costAmount,
      costCurrency: schema.spoolEvents.costCurrency,
    })
    .from(schema.spoolEvents)
    .where(and(eq(schema.spoolEvents.printId, printId), eq(schema.spoolEvents.type, "print_use")))
    .orderBy(schema.spoolEvents.id)
    .all();

  const lines: PrintCostLine[] = rows.map((r) => {
    const before: StoredCost | null =
      r.costAmount === null || r.costCurrency === null ? null : { amount: r.costAmount, currency: r.costCurrency };
    // print_use lines carry a negative delta: the grams used are its opposite
    const grams = r.deltaG === null || r.deltaG === undefined || r.deltaG >= 0 ? null : -r.deltaG;
    const base = { eventId: r.id, spoolId: r.spoolId, at: r.at, grams };
    if (grams === null || grams <= 0) return { ...base, before, after: before, status: "kept-no-grams" };
    const today = eventCost(db, r.spoolId, grams);
    if (today === null) return { ...base, before, after: before, status: "kept-unknown" };
    const next: StoredCost = { amount: today.amount, currency: today.currency };
    if (before === null) return { ...base, before, after: next, status: "filled" };
    if (sameCost(before, next)) return { ...base, before, after: before, status: "same" };
    return { ...base, before, after: next, status: "changed" };
  });

  const before = totalOf(lines.map((l) => l.before));
  const after = totalOf(lines.map((l) => l.after));
  const changes = lines.filter((l) => l.status === "changed" || l.status === "filled").length;
  return {
    printId,
    lines,
    before,
    after,
    changes,
    blocked: before !== null && after === null,
    fingerprint: JSON.stringify(lines.map((l) => [l.eventId, l.before, l.after])),
  };
}

/**
 * Applies the recalculation: re-plans inside the transaction, refuses a blocked plan or one that changed since the review, writes
 * only the cost columns of the changed lines, and writes one audit line. A plan with no change writes nothing and no audit line.
 */
export function applyPrintCostRecalc(printId: number, expectedFingerprint: string, db: DBX = getDb()): PrintCostRecalc {
  const S = schema;
  const run = (tx: DBX): PrintCostRecalc => {
    const plan = planPrintCostRecalc(printId, tx);
    if (plan.blocked) throw new AppError("prints.recalc.blocked");
    if (plan.fingerprint !== expectedFingerprint) throw new AppError("stock.error.planChanged");
    if (plan.changes === 0) return plan;
    for (const l of plan.lines) {
      if ((l.status === "changed" || l.status === "filled") && l.after !== null) {
        tx.update(S.spoolEvents)
          .set({ costAmount: l.after.amount, costCurrency: l.after.currency })
          .where(eq(S.spoolEvents.id, l.eventId))
          .run();
      }
    }
    const st = storedT(tx);
    audit(
      "print",
      printId,
      "recalc_cost",
      st("audit.print.recalc", {
        before: plan.before ? `${plan.before.amount.toFixed(2)} ${plan.before.currency}` : st("prints.cost.unknown"),
        after: plan.after ? `${plan.after.amount.toFixed(2)} ${plan.after.currency}` : st("prints.cost.unknown"),
      }),
      tx,
    );
    return plan;
  };
  return "rollback" in db ? run(db) : db.transaction(run);
}
