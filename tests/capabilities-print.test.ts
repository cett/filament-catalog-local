import { eq, inArray } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { addPrintEntryAction, mergePrintsAction, recalcPrintCostAction, updatePrintAction } from "@/app/actions";
import { getDb, schema } from "@/db/client";
import { execute, getCapability, type CapabilityContext } from "@/server/capabilities";
import { printRecalcView } from "@/server/capabilities/plan-views";
import { savePrinter } from "@/server/equipment";
import { setSetting } from "@/server/settings";
import { addSpoolEvent, createPurchase, mergeSelectedPrints, planPrintCostRecalc } from "@/server/stock";
import { updateListedPrintFacts } from "@/server/stock/prints";
import { newProfile, newSpool, spoolState } from "./capabilities-helpers";

// PARITY of the print capabilities with the server actions, the way capabilities-spool.test.ts does it for the spool: the same
// scenario through the form action and through the capability, on twins, and the stored state must be identical.

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));

beforeAll(() => setSetting("language", "en"));

const ctx: CapabilityContext = { source: "mcp", actor: "agent-a" };
const call = (name: string, input: unknown) => execute(getCapability(name)!, input, ctx);
const form = (o: Record<string, string | string[]>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(o)) for (const x of Array.isArray(v) ? v : [v]) fd.append(k, x);
  return fd;
};
async function redirectOf(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (e) {
    const m = e instanceof Error ? /^REDIRECT:([\s\S]*)$/.exec(e.message) : null;
    if (m) return m[1];
    throw e;
  }
  throw new Error("the action did not redirect");
}
const flash = (url: string, kind: "ok" | "err") => {
  const m = new RegExp(`[?&]${kind}=([^&#]*)`).exec(url);
  return m ? decodeURIComponent(m[1]) : null;
};
const ok = (r: Awaited<ReturnType<typeof call>>) => {
  expect(r.ok).toBe(true);
  return (r as { ok: true; value: unknown }).value;
};
const fail = (r: Awaited<ReturnType<typeof call>>) => {
  expect(r.ok).toBe(false);
  return (r as { ok: false; error: { code: string; message: string; details?: unknown } }).error;
};

const noEv = {
  remainingG: null,
  usedG: null,
  isEstimate: false,
  dryTempC: null,
  dryHours: null,
  newStatus: null,
  note: null,
  printNote: null,
};
const printRows = () => getDb().select().from(schema.prints).all();
const printById = (id: number) => getDb().select().from(schema.prints).where(eq(schema.prints.id, id)).get();
const eventsOfPrint = (id: number) => getDb().select().from(schema.spoolEvents).where(eq(schema.spoolEvents.printId, id)).all();

/** A print of one line on a fresh spool, made through the event writer. Returns the print id and the spool. */
function onePrint(name: string, usedG = 50, at = "2026-05-01") {
  const s = newSpool();
  addSpoolEvent(s.id, { ...noEv, type: "print_use", at, usedG, note: name, printFailed: false } as never);
  const id = getDb().select().from(schema.spoolEvents).where(eq(schema.spoolEvents.spoolId, s.id)).get()!.printId!;
  return { id, spool: s };
}

describe("print_add", () => {
  it("stores the same print and lines as the entry form: a name, a note, a failed flag and two spools", async () => {
    const a = [newSpool(), newSpool()];
    const b = [newSpool(), newSpool()];
    const url = await redirectOf(() =>
      addPrintEntryAction(
        form({
          name: "Bracket",
          at: "2026-05-02",
          note: "second try",
          failed: "1",
          printer: "",
          lines: JSON.stringify([
            { spoolId: a[0].id, usedG: "30" },
            { spoolId: a[1].id, usedG: "12,5" },
          ]),
        }),
      ),
    );
    expect(flash(url, "ok")).toBeTruthy();
    const r = ok(
      await call("print_add", {
        name: "Bracket",
        at: "2026-05-02",
        note: "second try",
        failed: true,
        lines: [
          { spool_code: b[0].code, used_g: 30 },
          { spool_code: b[1].code, used_g: 12.5 },
        ],
      }),
    ) as { id: number };
    expect(spoolState(b[0].id)).toEqual(spoolState(a[0].id));
    expect(spoolState(b[1].id)).toEqual(spoolState(a[1].id));
    expect(spoolState(b[0].id).events[0].print).toEqual({ name: "Bracket", note: "second try", failed: true });
    expect(eventsOfPrint(r.id)).toHaveLength(2);
    expect(spoolState(b[1].id).spool?.remainingG).toBe(987.5);
  });

  it("the answer keeps `id` and adds the state of each spool of the lines once, in the order of first use, equal to spool_get", async () => {
    const [s1, s2] = [newSpool(), newSpool()];
    // the first spool is used on two lines: it appears once in the answer
    const r = ok(
      await call("print_add", {
        name: "Twice",
        at: "2026-05-03",
        lines: [
          { spool_code: s2.code, used_g: 10 },
          { spool_code: s1.code, used_g: 4 },
          { spool_code: s2.code, used_g: 6 },
        ],
      }),
    ) as { id: number; spools: { code: string; remainingG: number }[] };
    expect(typeof r.id).toBe("number");
    expect(r.spools.map((s) => s.code)).toEqual([s2.code, s1.code]);
    for (const s of r.spools) expect(ok(await call("spool_get", { spool_code: s.code }))).toMatchObject(s);
    expect(r.spools[0].remainingG).toBe(984);
    expect(Object.keys(r.spools[0])).not.toContain("id");
  });

  it("a refused print returns no state and writes nothing", async () => {
    const s = newSpool();
    const before = printRows().length;
    expect(fail(await call("print_add", { name: "Z", at: "2026-05-02", lines: [{ spool_code: "FC-9999", used_g: 5 }] })).code).toBe(
      "not_found",
    );
    expect(printRows().length).toBe(before);
    expect(spoolState(s.id).events).toHaveLength(0);
  });

  it("without a printer, no printer is stored (the entry form with no choice sends none)", async () => {
    const s = newSpool();
    const r = ok(await call("print_add", { name: "Plain", at: "2026-05-02", lines: [{ spool_code: s.code, used_g: 5 }] })) as {
      id: number;
    };
    expect(printById(r.id)?.printerProfileId).toBeNull();
  });

  it("a printer profile id that does not exist is not_found, and the whole print is rolled back", async () => {
    const s = newSpool();
    const before = printRows().length;
    const err = fail(
      await call("print_add", { name: "Ghost", at: "2026-05-02", printer_profile_id: 987654, lines: [{ spool_code: s.code, used_g: 5 }] }),
    );
    expect(err.code).toBe("not_found");
    expect(printRows()).toHaveLength(before);
    expect(spoolState(s.id).events).toEqual([]);
  });

  it("a line on a spool that does not exist, or with no lines, writes nothing", async () => {
    const good = newSpool();
    const before = printRows().length;
    const missing = fail(
      await call("print_add", {
        name: "Half",
        at: "2026-05-02",
        lines: [
          { spool_code: good.code, used_g: 5 },
          { spool_code: "FC-9999", used_g: 5 },
        ],
      }),
    );
    expect(missing.code).toBe("not_found");
    expect(fail(await call("print_add", { name: "None", at: "2026-05-02", lines: [] })).code).toBe("invalid_input");
    expect(printRows()).toHaveLength(before);
    expect(spoolState(good.id).events).toEqual([]);
  });

  it("a line dated before a stored event is refused with the form's text, and the earlier lines are rolled back", async () => {
    const [x, y] = [newSpool(), newSpool()];
    const [x2, y2] = [newSpool(), newSpool()];
    for (const s of [y, y2]) addSpoolEvent(s.id, { ...noEv, type: "measure", at: "2026-06-01", remainingG: 900 } as never);
    const url = await redirectOf(() =>
      addPrintEntryAction(
        form({
          name: "Late",
          at: "2026-05-01",
          printer: "",
          lines: JSON.stringify([
            { spoolId: x.id, usedG: "5" },
            { spoolId: y.id, usedG: "5" },
          ]),
        }),
      ),
    );
    const err = fail(
      await call("print_add", {
        name: "Late",
        at: "2026-05-01",
        lines: [
          { spool_code: x2.code, used_g: 5 },
          { spool_code: y2.code, used_g: 5 },
        ],
      }),
    );
    expect(err.code).toBe("rule_violation");
    expect(flash(url, "err")).toBe(err.message);
    expect(spoolState(x2.id).events).toEqual([]);
    expect(spoolState(x2.id)).toEqual(spoolState(x.id));
  });

  it("a negative or zero amount and an unknown field are invalid_input", async () => {
    const s = newSpool();
    expect(fail(await call("print_add", { name: "Z", at: "2026-05-02", lines: [{ spool_code: s.code, used_g: 0 }] })).code).toBe(
      "invalid_input",
    );
    expect(fail(await call("print_add", { name: "Z", at: "2026-05-02", lines: [{ spool_code: s.code, used_g: 5, extra: 1 }] })).code).toBe(
      "invalid_input",
    );
    expect(
      fail(await call("print_add", { name: "Z", at: "2026-05-02", colour: "red", lines: [{ spool_code: s.code, used_g: 5 }] })).code,
    ).toBe("invalid_input");
    expect(spoolState(s.id).events).toEqual([]);
  });
});

describe("print_update", () => {
  it("trims the name and turns an empty note into none, as the edit page does", async () => {
    const [p, q] = [onePrint("Old name"), onePrint("Old name")];
    await redirectOf(() => updatePrintAction(form({ id: String(p.id), name: "  Cube  ", note: "   ", failed: "1" })));
    ok(await call("print_update", { print_id: q.id, name: "  Cube  ", note: "   ", failed: true }));
    const [a, b] = [printById(p.id)!, printById(q.id)!];
    expect({ name: b.name, note: b.note, failed: b.failed }).toEqual({ name: a.name, note: a.note, failed: a.failed });
    expect({ name: b.name, note: b.note, failed: b.failed }).toEqual({ name: "Cube", note: null, failed: true });
  });

  it("keeps a note that has text, trimmed, the same as the edit page", async () => {
    const [p, q] = [onePrint("Old name"), onePrint("Old name")];
    await redirectOf(() => updatePrintAction(form({ id: String(p.id), name: "Cube", note: "  second try  ", failed: "" })));
    ok(await call("print_update", { print_id: q.id, name: "Cube", note: "  second try  ", failed: false }));
    const [a, b] = [printById(p.id)!, printById(q.id)!];
    expect({ name: b.name, note: b.note, failed: b.failed }).toEqual({ name: a.name, note: a.note, failed: a.failed });
    expect(b.note).toBe("second try");
  });

  it("an empty name is the unnamed print, and a missing field is refused (it would otherwise clear the flag)", async () => {
    const p = onePrint("Named");
    ok(await call("print_update", { print_id: p.id, name: "", note: null, failed: false }));
    expect(printById(p.id)?.name).toBe("");
    expect(fail(await call("print_update", { print_id: p.id, name: "x" })).code).toBe("invalid_input");
    expect(printById(p.id)?.name).toBe("");
  });

  it("keeps the printer when it is left out, sets it with an id and clears it with null", async () => {
    const prn = savePrinter({ name: "Printer one" } as never);
    const printerId = getDb().select().from(schema.printerProfiles).all().at(-1)!.id;
    expect(prn).not.toBeUndefined();
    const p = onePrint("With printer");
    ok(await call("print_update", { print_id: p.id, name: "n", note: null, failed: false, printer_profile_id: printerId }));
    expect(printById(p.id)?.printerProfileId).toBe(printerId);
    ok(await call("print_update", { print_id: p.id, name: "n2", note: null, failed: false }));
    expect(printById(p.id)).toMatchObject({ name: "n2", printerProfileId: printerId });
    ok(await call("print_update", { print_id: p.id, name: "n3", note: null, failed: false, printer_profile_id: null }));
    expect(printById(p.id)?.printerProfileId).toBeNull();
    expect(
      fail(await call("print_update", { print_id: p.id, name: "n", note: null, failed: false, printer_profile_id: 987654 })).code,
    ).toBe("not_found");
  });

  it("an unknown print is not_found and a text over the limit is invalid_input", async () => {
    expect(fail(await call("print_update", { print_id: 987654, name: "x", note: null, failed: false })).code).toBe("not_found");
    const p = onePrint("Limit");
    expect(fail(await call("print_update", { print_id: p.id, name: "x".repeat(2001), note: null, failed: false })).code).toBe(
      "invalid_input",
    );
    expect(printById(p.id)?.name).toBe("Limit");
  });

  it("updateListedPrintFacts itself normalises (the rule lives in the domain, not in the form)", () => {
    const p = onePrint("Domain");
    updateListedPrintFacts(p.id, { name: " Trim me ", note: "  keep  ", failed: false });
    expect(printById(p.id)).toMatchObject({ name: "Trim me", note: "keep" });
  });
});

describe("print_merge", () => {
  /** Three prints on three spools, the middle one the merge target. */
  const trio = () => [onePrint("One", 10), onePrint("Two", 20), onePrint("Three", 30)];
  const merged = (ids: number[]) => ({
    rows: printRows()
      .filter((p) => ids.includes(p.id))
      .map((p) => ({ name: p.name, note: p.note, failed: p.failed, events: eventsOfPrint(p.id).length })),
    gone: ids.filter((id) => !printById(id)),
  });

  it("merges the same way as the list's merge button: the sources disappear and their lines move to the target", async () => {
    const a = trio();
    const b = trio();
    const url = await redirectOf(() => mergePrintsAction(form({ ids: a.map((p) => String(p.id)), target: String(a[1].id) })));
    expect(flash(url, "ok")).toBeTruthy();
    ok(await call("print_merge", { target_print_id: b[1].id, source_print_ids: [b[0].id, b[2].id], confirm: true }));
    const [ma, mb] = [merged(a.map((p) => p.id)), merged(b.map((p) => p.id))];
    expect(mb).toEqual({ rows: [{ name: "Two", note: null, failed: false, events: 3 }], gone: [expect.any(Number), expect.any(Number)] });
    expect(mb.rows).toEqual(ma.rows);
    expect(mb.gone).toHaveLength(ma.gone.length);
  });

  it("without confirm nothing is merged, and the answer names the prints", async () => {
    const t = trio();
    const err = fail(await call("print_merge", { target_print_id: t[1].id, source_print_ids: [t[0].id] }));
    expect(err.code).toBe("confirm_required");
    expect(err.message).toContain(String(t[0].id));
    expect(printById(t[0].id)).toBeDefined();
  });

  it("a source that is gone refuses the whole merge (not_found), and no print is touched", async () => {
    const t = trio();
    const err = fail(await call("print_merge", { target_print_id: t[1].id, source_print_ids: [t[0].id, 987654], confirm: true }));
    expect(err.code).toBe("not_found");
    expect(merged(t.map((p) => p.id)).gone).toEqual([]);
    expect(eventsOfPrint(t[1].id)).toHaveLength(1);
  });

  it("the target alone is not a merge: the same text as the form, invalid_input", async () => {
    const t = trio();
    const url = await redirectOf(() => mergePrintsAction(form({ ids: [String(t[1].id)], target: String(t[1].id) })));
    const err = fail(await call("print_merge", { target_print_id: t[1].id, source_print_ids: [t[1].id], confirm: true }));
    expect(err.code).toBe("invalid_input");
    expect(flash(url, "err")).toBe(err.message);
  });

  it("an empty list of sources and a source that is not a positive whole number are invalid_input", async () => {
    const t = trio();
    for (const sources of [[], [0], [-3], [1.5]])
      expect(fail(await call("print_merge", { target_print_id: t[1].id, source_print_ids: sources, confirm: true })).code).toBe(
        "invalid_input",
      );
  });

  it("mergeSelectedPrints (domain): a target that is not a positive whole number is the form's 'pick a target' error", () => {
    for (const target of [0, -1, NaN, 2.5]) expect(() => mergeSelectedPrints(target, [1, 2])).toThrow(/mergeNoTarget/);
    expect(() => mergeSelectedPrints(5, [5])).toThrow(/mergeFew/);
    expect(() => mergeSelectedPrints(5, [])).toThrow(/mergeFew/);
  });

  it("the form with no radio picked reports the missing target, as it did before the rule moved", async () => {
    const t = trio();
    const url = await redirectOf(() => mergePrintsAction(form({ ids: [String(t[0].id), String(t[1].id)] })));
    expect(flash(url, "err")).toBe("Pick the print to keep with its radio button");
    expect(merged(t.map((p) => p.id)).gone).toEqual([]);
  });
});

describe("print_cost_recalc_preview and print_cost_recalc_apply", () => {
  let n = 0;
  /** A bought spool (1000 g at `unitPrice`), one print of 100 g on it, then the price changes to `later`. */
  function priced(unitPrice: number, later: number) {
    const profileId = newProfile();
    const bought = createPurchase({
      purchasedAt: "2026-08-01",
      seller: null,
      orderReference: null,
      currency: "HUF",
      shippingTotal: null,
      discountTotal: null,
      orderTotal: null,
      sourceKind: "manual",
      sourceReference: null,
      notes: null,
      receivedAt: null,
      location: null,
      items: [{ profileId, variant: null, quantity: 1, unitPrice, shippingShare: 0, discountShare: 0 }],
    });
    addSpoolEvent(bought.spoolIds[0], {
      ...noEv,
      type: "print_use",
      at: "2026-08-02",
      usedG: 100,
      note: `Priced ${++n}`,
      printFailed: false,
    } as never);
    getDb().update(schema.purchaseItems).set({ unitPrice: later }).where(eq(schema.purchaseItems.purchaseId, bought.purchaseId)).run();
    const printId = getDb().select().from(schema.spoolEvents).where(eq(schema.spoolEvents.spoolId, bought.spoolIds[0])).get()!.printId!;
    return { printId, spoolId: bought.spoolIds[0] };
  }
  const cost = (printId: number) => eventsOfPrint(printId).map((e) => [e.costAmount, e.costCurrency]);

  it("the preview is the domain plan with each spool named by its code, and writes nothing", async () => {
    const p = priced(10000, 12000);
    const before = cost(p.printId);
    const plan = ok(await call("print_cost_recalc_preview", { print_id: p.printId })) as {
      changes: number;
      fingerprint: string;
      lines: Record<string, unknown>[];
    };
    const domain = planPrintCostRecalc(p.printId);
    // the same plan, line for line, except that the database id of the spool is replaced by its code
    expect(plan).toEqual(printRecalcView(domain));
    expect(plan.fingerprint).toBe(domain.fingerprint);
    expect(plan.lines).toHaveLength(domain.lines.length);
    expect(plan.changes).toBe(1);
    for (const l of plan.lines) {
      expect(Object.keys(l)).not.toContain("spoolId");
      expect(l.spoolCode).toBe(getDb().select().from(schema.spools).where(eq(schema.spools.id, p.spoolId)).get()!.code);
    }
    expect(cost(p.printId)).toEqual(before);
  });

  it("the apply stores what the approval button stores, and it needs the preview's fingerprint", async () => {
    const [a, b] = [priced(10000, 12000), priced(10000, 12000)];
    await redirectOf(() =>
      recalcPrintCostAction(form({ printId: String(a.printId), fingerprint: planPrintCostRecalc(a.printId).fingerprint })),
    );
    const plan = ok(await call("print_cost_recalc_preview", { print_id: b.printId })) as { fingerprint: string };
    ok(await call("print_cost_recalc_apply", { print_id: b.printId, fingerprint: plan.fingerprint }));
    expect(cost(b.printId)).toEqual(cost(a.printId));
    expect(cost(b.printId)).toEqual([[1200, "HUF"]]);
    expect(spoolState(b.spoolId).audit.map((x) => x.action)).toEqual(spoolState(a.spoolId).audit.map((x) => x.action));
  });

  it("a stale fingerprint is preview_stale and the stored cost stays", async () => {
    const p = priced(10000, 12000);
    const before = cost(p.printId);
    const err = fail(await call("print_cost_recalc_apply", { print_id: p.printId, fingerprint: "stale" }));
    expect(err.code).toBe("preview_stale");
    expect(cost(p.printId)).toEqual(before);
  });

  it("an unknown print previews to an empty plan, and an empty fingerprint is invalid_input", async () => {
    const plan = ok(await call("print_cost_recalc_preview", { print_id: 987654 })) as { lines: unknown[]; changes: number };
    expect(plan.changes).toBe(0);
    expect(fail(await call("print_cost_recalc_apply", { print_id: 1, fingerprint: "" })).code).toBe("invalid_input");
  });

  it("the plan of one print leaves the others as they are", async () => {
    const [a, b] = [priced(10000, 12000), priced(10000, 15000)];
    const plan = ok(await call("print_cost_recalc_preview", { print_id: a.printId })) as { fingerprint: string };
    ok(await call("print_cost_recalc_apply", { print_id: a.printId, fingerprint: plan.fingerprint }));
    expect(cost(b.printId)).toEqual([[1000, "HUF"]]);
    expect(
      getDb()
        .select()
        .from(schema.spoolEvents)
        .where(inArray(schema.spoolEvents.printId, [a.printId]))
        .all(),
    ).toHaveLength(1);
  });
});
