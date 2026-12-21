import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { createApiToken } from "@/server/api-tokens/store";
import { exposedTools, handleMcpMessage, type McpContext } from "@/server/mcp/protocol";
import { addSpoolEvent } from "@/server/stock";
import { newSpool } from "./capabilities-helpers";

// The database id of a spool never leaves the server: an agent names a spool by its CODE. This sweeps EVERY exposed tool that
// touches a spool, not only the two places that leaked once (the plan of a preview and of a review answer), and looks at the KEYS of
// the answer, not at a value: an id that happens to equal some other number would hide from a value check.

const token = createApiToken("agent-a");
const ctx: McpContext = { source: "mcp", actor: "agent-a", tokenId: token.id, tools: exposedTools() };
let rpcId = 0;
/** The tools the sweep really called: the coverage guard below compares it with the exposed set. */
const called = new Set<string>();
const call = async (name: string, args: unknown = {}) => {
  called.add(name);
  const r = await handleMcpMessage(
    { jsonrpc: "2.0", id: ++rpcId, method: "tools/call", params: { name: `filament_${name}`, arguments: args } },
    ctx,
  );
  if (!r || !("result" in r)) throw new Error(`${name}: expected a result`);
  const res = r.result as { content: { text: string }[]; isError: boolean };
  return { name, isError: res.isError, text: res.content[0]!.text, body: JSON.parse(res.content[0]!.text) as unknown };
};

const SPOOL_KEYS = new Set(["spool", "spools"]);

/**
 * Paths where a spool object carries an `id` key, or where any key says spool id. An object is a spool when it sits under a `spool` or
 * `spools` key, or when its `code` is a spool code. The profile inside a spool is not one (its id is public: it is an input).
 */
function spoolIdLeaks(value: unknown, path = "$", asSpool = false): string[] {
  if (Array.isArray(value)) return value.flatMap((v, i) => spoolIdLeaks(v, `${path}[${i}]`, asSpool));
  if (value === null || typeof value !== "object") return [];
  const obj = value as Record<string, unknown>;
  const isSpool = asSpool || (typeof obj.code === "string" && /^FC-/.test(obj.code));
  const found: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    if ((isSpool && k === "id") || k === "spoolId" || k === "spool_id") found.push(`${path}.${k}`);
    found.push(...spoolIdLeaks(v, `${path}.${k}`, SPOOL_KEYS.has(k)));
  }
  return found;
}

describe("the leak finder itself", () => {
  it("finds an id key on a spool under spool / spools, on a coded object, and a spool_id key anywhere", () => {
    expect(spoolIdLeaks({ plan: { spool: { id: 7, code: "FC-0007" } } })).toEqual(["$.plan.spool.id"]);
    expect(spoolIdLeaks({ spools: [{ id: 7 }, { code: "FC-0002" }] })).toEqual(["$.spools[0].id"]);
    expect(spoolIdLeaks({ items: [{ code: "FC-0001", id: 3, profile: { id: 9 } }] })).toEqual(["$.items[0].id"]);
    expect(spoolIdLeaks({ a: { spool_id: 1 }, b: { spoolId: 1 } })).toEqual(["$.a.spool_id", "$.b.spoolId"]);
  });

  it("leaves an event id, a print id and the id of a profile alone", () => {
    expect(
      spoolIdLeaks({ plan: { event: { id: 4 }, laterEvents: [{ id: 5 }] }, id: 2, profile: { id: 3 }, spool: { code: "FC-1" } }),
    ).toEqual([]);
  });
});

describe("no exposed tool shows the id of a spool", () => {
  it("every tool that touches a spool answers without one, for a spool with an unusual id", async () => {
    // an id nobody would guess; the key rule does not depend on it, the assertion on the id below only proves the setup is not trivial
    for (let i = 0; i < 6; i++) newSpool();
    const s = newSpool({ initialWeightG: 1000 });
    expect(s.id).toBeGreaterThanOrEqual(7);
    const note = (at: string) => ({ type: "note", at, note: `n-${at}` });
    for (const [at, g] of [
      ["2026-04-01", 900],
      ["2026-04-10", 700],
    ] as const)
      addSpoolEvent(s.id, {
        type: "measure",
        at,
        remainingG: g,
        usedG: null,
        isEstimate: false,
        dryTempC: null,
        dryHours: null,
        newStatus: null,
        note: null,
        printNote: null,
        printFailed: false,
      } as never);
    const [first, last] = getDb()
      .select()
      .from(schema.spoolEvents)
      .where(eq(schema.spoolEvents.spoolId, s.id))
      .all()
      .sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id);

    const answers = [];
    // the three previews, and the review answer of an event dated before a stored one
    answers.push(await call("spool_event_preview", { spool_code: s.code, change: "add", ...note("2026-04-20") }));
    answers.push(
      await call("spool_event_preview", {
        spool_code: s.code,
        change: "edit",
        event_id: first!.id,
        type: "measure",
        at: "2026-04-02",
        remaining_g: 850,
      }),
    );
    const del = await call("spool_event_preview", { spool_code: s.code, change: "delete", event_id: last!.id });
    answers.push(del);
    const review = await call("spool_event_add", { spool_code: s.code, ...note("2026-04-05") });
    expect((review.body as { status: string }).status).toBe("review");
    answers.push(review);
    // the writers: a normal add, the apply of the delete, an update, a drying, a print
    answers.push(await call("spool_event_add", { spool_code: s.code, ...note("2026-05-01") }));
    // the add above moved the data, so the fingerprint of the first delete preview is stale: preview again for a fresh one
    const fresh = await call("spool_event_preview", { spool_code: s.code, change: "delete", event_id: last!.id });
    answers.push(
      await call("spool_event_apply", {
        spool_code: s.code,
        change: "delete",
        event_id: last!.id,
        fingerprint: (fresh.body as { fingerprint: string }).fingerprint,
      }),
    );
    answers.push(await call("spool_update", { spool_code: s.code, location: "Shelf Q" }));
    answers.push(await call("spool_dry_batch", { spool_codes: [s.code], dry_temp_c: 50, dry_hours: 4, at: "2026-06-01" }));
    const print = await call("print_add", { name: "Bracket", at: "2026-06-02", lines: [{ spool_code: s.code, used_g: 5 }] });
    answers.push(print);
    // the reads that list or show a spool
    answers.push(await call("spool_get", { spool_code: s.code }));
    answers.push(await call("spool_list", {}));
    answers.push(await call("profile_get", { profile_id: s.pid }));
    answers.push(await call("print_get", { print_id: (print.body as { id: number }).id }));
    // the writer that adds a spool, and the cost recalculation of the print above (its lines name a spool)
    answers.push(await call("spool_add", { profile_id: s.pid }));
    const printId = (print.body as { id: number }).id;
    const recalc = await call("print_cost_recalc_preview", { print_id: printId });
    answers.push(recalc);
    answers.push(
      await call("print_cost_recalc_apply", { print_id: printId, fingerprint: (recalc.body as { fingerprint: string }).fingerprint }),
    );
    // the recalculation had lines with a spool, so the finder had something to look at
    expect((recalc.body as { lines: unknown[] }).lines.length).toBeGreaterThan(0);

    // the purchase tools, over a purchase with two spools: a plan that DELETES one and a plan that MOVES both (real plans, not an
    // empty one, so the views have spools to hide), then the apply with the explicit yes, and the readers that list or show a purchase
    const bought = await call("purchase_create", {
      purchased_at: "2026-05-01",
      seller: "Shop A",
      items: [{ profile_id: s.pid, quantity: 2, unit_price: 20 }],
    });
    answers.push(bought);
    const purchaseId = (bought.body as { purchaseId: number }).purchaseId;
    const item = getDb().select().from(schema.purchaseItems).where(eq(schema.purchaseItems.purchaseId, purchaseId)).get()!;
    const replace = (profileId: number, quantity: number) => ({
      purchase_id: purchaseId,
      purchased_at: "2026-05-01",
      seller: "Shop A",
      seller_url: null,
      order_reference: null,
      shipping_total: null,
      discount_total: null,
      order_total: null,
      notes: null,
      received_at: null,
      location: null,
      items: [
        {
          id: item.id,
          profile_id: profileId,
          variant: null,
          quantity,
          unit_price: 20,
          shipping_share: null,
          discount_share: null,
        },
      ],
    });
    const movePlan = await call("purchase_update_preview", replace(newSpool().pid, 2));
    answers.push(movePlan);
    expect((movePlan.body as { spoolsToMove: unknown[] }).spoolsToMove).toHaveLength(2);
    const deletePlan = await call("purchase_update_preview", replace(s.pid, 1));
    answers.push(deletePlan);
    expect((deletePlan.body as { spoolsToDelete: unknown[] }).spoolsToDelete).toHaveLength(1);
    const refused = await call("purchase_update_apply", {
      ...replace(s.pid, 1),
      fingerprint: (deletePlan.body as { fingerprint: string }).fingerprint,
    });
    // the refusal names the spool by code, and its text and details carry no id key either
    expect(refused.isError).toBe(true);
    expect(spoolIdLeaks(refused.body), "the confirm_required answer shows the id of a spool").toEqual([]);
    answers.push({ ...refused, isError: false });
    answers.push(
      await call("purchase_update_apply", {
        ...replace(s.pid, 1),
        fingerprint: (deletePlan.body as { fingerprint: string }).fingerprint,
        confirm_removal: true,
      }),
    );
    answers.push(await call("purchase_get", { purchase_id: purchaseId }));
    answers.push(await call("purchase_list", {}));
    answers.push(await call("print_list", {}));
    answers.push(await call("print_update", { print_id: printId, name: "Bracket 2", note: null, failed: false }));
    answers.push(await call("costs_stock", {}));
    answers.push(await call("audit_list", {}));

    for (const a of answers) {
      expect(a.isError, `${a.name} answered an error: ${a.text}`).toBe(false);
      expect(spoolIdLeaks(a.body), `${a.name} shows the id of a spool`).toEqual([]);
    }
    // not vacuous: the answers about this spool carry its code, so the key rule had spool objects to look at (the purchase calls are
    // about two other spools, whose codes the plans and the refusal carry: the plans were checked above to hold spools to delete / move)
    expect(answers.filter((a) => a.text.includes(s.code)).length).toBeGreaterThanOrEqual(17);
  });
});

/**
 * The exposed tools the sweep above does NOT call, each with the reason that no spool can be in its answer. A tool that is neither
 * called by the sweep nor named here fails the guard: a new exposed tool forces the decision "does it touch a spool?" with a real
 * call or with a written reason. (This guard was missing when two previews that show spools were exposed and nobody swept them.)
 */
const NO_SPOOL_IN_ANSWER: Readonly<Record<string, string>> = {
  describe: "the machine description of the tools: names and schemas, no stored row",
  profile_list: "lists material profiles; a profile row carries no spool",
  profile_field_values: "the distinct values of one profile field",
  purchase_suggestions: "suggests profiles and sellers for a new purchase, from profile and purchase text",
  costs_summary: "aggregate amounts",
  costs_spend: "aggregate amounts by period",
  costs_suppliers: "aggregate amounts by seller",
  equipment_get: "the printer and the dryer profile",
  profile_create: "answers with the new profile",
  profile_create_from_catalog: "answers with the new profile",
  profile_update: "answers with the profile",
  profile_note_add: "answers {added}",
  profile_source_add: "answers {added}",
  profile_print_profile_add: "answers the new print profile",
  profile_print_profile_update: "answers the print profile",
  equipment_printer_save: "answers the printer profile",
  equipment_dryer_save: "answers the dryer profile",
  equipment_drying_thresholds_save: "answers the four thresholds",
  settings_low_stock_save: "answers the stored value",
  settings_system_currency_save: "answers the stored value",
  settings_advanced_save: "answers the stored values",
  document_upload: "answers the document id of a profile",
  demo_load: "answers the counts of the demo data",
  backup_create: "answers the file name, the size, the time and the count of the copies",
};

describe("every exposed tool is swept with a real call or named with a reason", () => {
  it("no exposed tool is in neither list, none is in both, and the exemption list holds no stale name", () => {
    const exposed = exposedTools().map((c) => c.name);
    const uncovered = exposed.filter((n) => !called.has(n) && !(n in NO_SPOOL_IN_ANSWER));
    expect(uncovered, "an exposed tool the sweep does not call and no reason covers").toEqual([]);
    expect(
      Object.keys(NO_SPOOL_IN_ANSWER).filter((n) => called.has(n)),
      "named as exempt but swept: drop it from the list",
    ).toEqual([]);
    expect(
      Object.keys(NO_SPOOL_IN_ANSWER).filter((n) => !exposed.includes(n)),
      "named but not an exposed tool",
    ).toEqual([]);
    for (const [name, why] of Object.entries(NO_SPOOL_IN_ANSWER)) expect(why.length, name).toBeGreaterThan(10);
  });
});
