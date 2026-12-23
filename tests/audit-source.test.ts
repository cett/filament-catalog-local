import { desc, eq, gt } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { audit } from "@/server/audit";
import { execute, getCapability, type CapabilityContext } from "@/server/capabilities";
import { AUDIT_SOURCES, countAuditEvents, listAuditEvents, parseAuditSource } from "@/server/data-overview";
import { clearDryer, clearPrinter, patchPrinter, saveDryer, savePrinter } from "@/server/equipment";
import { loadDemo, removeDemo } from "@/server/demo";
import { currentRequestContext, runWithRequestContext, UI_CONTEXT } from "@/server/request-context";
import { saveAdvancedValues, saveCatalogSettings, saveLowStockG } from "@/server/app-settings";
import { clearDryingThresholds, saveDryingThresholds } from "@/server/drying-settings";
import { addNote, addSource, deleteNote, deleteSource, insertNote, insertSource } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { addSpoolEvent, mergeListedPrints } from "@/server/stock";
import { addPrintEntry } from "@/server/stock/print-entry";
import { updateListedPrintFacts } from "@/server/stock/prints";
import { setSystemCurrency } from "@/server/system-currency";
import { newProfile, newSpool } from "./capabilities-helpers";

// S0b and S0c: every audit row carries the surface it came from (ui, mcp, rest) and the actor, and every write the interface made
// without a log line now has one. The context is set by the shared executor only; outside a capability call a row is `ui`.

beforeAll(() => setSetting("language", "en"));

const lastId = () =>
  getDb().select({ id: schema.auditEvents.id }).from(schema.auditEvents).orderBy(desc(schema.auditEvents.id)).get()?.id ?? 0;
/** The audit rows written after `mark`, oldest first. */
const since = (mark: number) =>
  getDb().select().from(schema.auditEvents).where(gt(schema.auditEvents.id, mark)).orderBy(schema.auditEvents.id).all();
/** What one step wrote: the rows after the mark, reduced to what a test asserts. */
function wrote(step: () => unknown) {
  const mark = lastId();
  step();
  return since(mark).map((r) => ({
    entity: r.entity,
    entityId: r.entityId,
    action: r.action,
    summary: r.summary,
    source: r.source,
    actor: r.actor,
  }));
}

const mcp: CapabilityContext = { source: "mcp", actor: "agent-a" };
const rest: CapabilityContext = { source: "rest", actor: "agent-b" };
const call = (name: string, input: unknown, ctx: CapabilityContext = mcp) => execute(getCapability(name)!, input, ctx);

describe("the request context", () => {
  it("is the interface with no actor outside a capability call", () => {
    expect(currentRequestContext()).toEqual({ source: "ui", actor: null });
    expect(UI_CONTEXT).toEqual({ source: "ui", actor: null });
  });

  it("is what the call sets inside it, and gone again after it", () => {
    const seen = runWithRequestContext({ source: "mcp", actor: "agent-a" }, () => currentRequestContext());
    expect(seen).toEqual({ source: "mcp", actor: "agent-a" });
    expect(currentRequestContext()).toEqual({ source: "ui", actor: null });
  });

  it("follows the awaits of the call", async () => {
    const seen = await runWithRequestContext({ source: "rest", actor: "agent-b" }, async () => {
      await Promise.resolve();
      await new Promise((r) => setTimeout(r, 1));
      return currentRequestContext();
    });
    expect(seen).toEqual({ source: "rest", actor: "agent-b" });
  });

  it("keeps two overlapping calls apart", async () => {
    const run = (source: "mcp" | "rest", actor: string, ms: number) =>
      runWithRequestContext({ source, actor }, async () => {
        await new Promise((r) => setTimeout(r, ms));
        return currentRequestContext();
      });
    const [a, b] = await Promise.all([run("mcp", "agent-a", 8), run("rest", "agent-b", 1)]);
    expect(a).toEqual({ source: "mcp", actor: "agent-a" });
    expect(b).toEqual({ source: "rest", actor: "agent-b" });
  });

  it("is a copy: changing the object that was passed in does not change the context", () => {
    const given = { source: "mcp" as const, actor: "agent-a" };
    const seen = runWithRequestContext(given, () => {
      given.actor = "agent-x";
      return currentRequestContext();
    });
    expect(seen.actor).toBe("agent-a");
  });
});

describe("audit() labels the row from the context", () => {
  it("a row written outside a capability call is ui with no actor", () => {
    const rows = wrote(() => audit("system", null, "probe", "plain"));
    expect(rows).toEqual([{ entity: "system", entityId: null, action: "probe", summary: "plain", source: "ui", actor: null }]);
  });

  it("a row written inside a call carries its source and actor", () => {
    const rows = wrote(() => runWithRequestContext({ source: "rest", actor: "agent-b" }, () => audit("system", null, "probe", "inside")));
    expect(rows[0]).toMatchObject({ source: "rest", actor: "agent-b" });
  });
});

describe("the shared executor sets the context around the domain call", () => {
  it.each([
    ["mcp", mcp],
    ["rest", rest],
  ] as const)("a write through %s leaves a row of that source and actor", async (source, ctx) => {
    const pid = newProfile();
    const mark = lastId();
    const r = await call("profile_note_add", { profile_id: pid, body: "a note" }, ctx);
    expect(r.ok).toBe(true);
    const written = since(mark);
    expect(written.map((w) => w.action)).toEqual(["note-add"]);
    expect(written[0]).toMatchObject({ source, actor: ctx.actor, entity: "profile", entityId: pid });
  });

  it("a call from the interface context is ui with no actor", async () => {
    const pid = newProfile();
    const mark = lastId();
    await call("profile_note_add", { profile_id: pid, body: "a note" }, { source: "ui", actor: null });
    expect(since(mark)[0]).toMatchObject({ source: "ui", actor: null });
  });

  it("the context does not leak out of the call: the next plain write is ui again", async () => {
    const pid = newProfile();
    await call("profile_note_add", { profile_id: pid, body: "a note" });
    const rows = wrote(() => addNote(pid, { body: "typed in", notedAt: "2026-06-01" }));
    expect(rows[0]).toMatchObject({ source: "ui", actor: null });
  });

  it("a refused call writes no row at all", async () => {
    const mark = lastId();
    const r = await call("profile_note_add", { profile_id: 999999, body: "x" });
    expect(r.ok).toBe(false);
    expect(since(mark)).toEqual([]);
  });

  it("a destructive call that still waits for its confirm writes no row", async () => {
    const mark = lastId();
    const r = await call("demo_remove", {});
    expect(r.ok).toBe(false);
    expect(since(mark)).toEqual([]);
  });

  it("settings and equipment written by an agent are labelled too", async () => {
    const mark = lastId();
    expect((await call("settings_low_stock_save", { low_stock_g: "150" }, rest)).ok).toBe(true);
    expect((await call("equipment_printer_save", { name: "Model-A" }, mcp)).ok).toBe(true);
    const rows = since(mark);
    expect(rows.map((r) => [r.action, r.source, r.actor])).toEqual([
      ["low-stock", "rest", "agent-b"],
      ["printer-save", "mcp", "agent-a"],
    ]);
  });
});

describe("the surfaces that had no log line now have one", () => {
  it("a note: added and deleted, with no text of the note in the log", () => {
    const pid = newProfile();
    const added = wrote(() => addNote(pid, { body: "secret-looking text", notedAt: "2026-06-01" }));
    expect(added).toEqual([{ entity: "profile", entityId: pid, action: "note-add", summary: "Note added", source: "ui", actor: null }]);
    const noteId = getDb().select().from(schema.notes).where(eq(schema.notes.profileId, pid)).get()!.id;
    expect(wrote(() => deleteNote(pid, noteId))).toEqual([
      { entity: "profile", entityId: pid, action: "note-delete", summary: "Note deleted", source: "ui", actor: null },
    ]);
    // a note that is not there: nothing removed, nothing logged
    expect(wrote(() => deleteNote(pid, noteId))).toEqual([]);
  });

  it("a source: added with its title and deleted with its title", () => {
    const pid = newProfile();
    let id = 0;
    const added = wrote(() => {
      id = addSource(pid, { url: null, title: "Maker page", sourceType: "own", retrievedAt: null, excerpt: null });
    });
    expect(added).toEqual([
      { entity: "profile", entityId: pid, action: "source-add", summary: "Source added: Maker page", source: "ui", actor: null },
    ]);
    expect(wrote(() => deleteSource(pid, id))).toEqual([
      { entity: "profile", entityId: pid, action: "source-delete", summary: "Source deleted: Maker page", source: "ui", actor: null },
    ]);
    expect(wrote(() => deleteSource(pid, id))).toEqual([]);
    // a source that belongs to another profile is not removed and not logged
    const other = newProfile();
    const otherSource = addSource(other, { url: null, title: "Other", sourceType: "own", retrievedAt: null, excerpt: null });
    expect(wrote(() => deleteSource(pid, otherSource))).toEqual([]);
  });

  it("the unlogged inserts used by an import or the demo write no row of their own", () => {
    const pid = newProfile();
    const rows = wrote(() => {
      insertNote(pid, { body: "bulk", notedAt: "2026-06-01" });
      insertSource(pid, { url: null, title: "bulk", sourceType: "own", retrievedAt: null, excerpt: null });
    });
    expect(rows).toEqual([]);
  });

  it("a print entry: one row for the print, however many spools it has", () => {
    const a = newSpool();
    const b = newSpool();
    let printId = 0;
    const rows = wrote(() => {
      printId = addPrintEntry({
        name: "Bracket",
        at: "2026-06-01T10:00:00.000Z",
        lines: [
          { spoolId: a.id, usedG: 10 },
          { spoolId: b.id, usedG: 5 },
        ],
      });
    });
    expect(rows).toEqual([
      { entity: "print", entityId: printId, action: "print-create", summary: "Print recorded: Bracket", source: "ui", actor: null },
    ]);
  });

  it("a print entry that is refused leaves no row behind", () => {
    const a = newSpool();
    const mark = lastId();
    expect(() =>
      addPrintEntry({
        name: "Bad",
        at: "2026-06-01T10:00:00.000Z",
        lines: [
          { spoolId: a.id, usedG: 10 },
          { spoolId: 999999, usedG: 5 },
        ],
      }),
    ).toThrow();
    expect(since(mark)).toEqual([]);
  });

  it("a print started by an event of a spool is not logged: an event is data, and the demo writes many", () => {
    const s = newSpool();
    const printsBefore = getDb().select().from(schema.prints).all().length;
    const rows = wrote(() =>
      addSpoolEvent(s.id, {
        type: "print_use",
        at: "2026-06-02T10:00:00.000Z",
        remainingG: null,
        usedG: "12",
        isEstimate: false,
        dryTempC: null,
        dryHours: null,
        newStatus: null,
        note: "Gear",
        printFailed: false,
      }),
    );
    // the print is written, the log is not
    expect(getDb().select().from(schema.prints).all()).toHaveLength(printsBefore + 1);
    expect(rows).toEqual([]);
  });

  it("an unnamed print is logged under the label of the unnamed print", () => {
    const s = newSpool();
    const rows = wrote(() => addPrintEntry({ name: "x", at: "2026-06-03T10:00:00.000Z", lines: [{ spoolId: s.id, usedG: 3 }] }));
    const printId = rows[0].entityId!;
    const edited = wrote(() => updateListedPrintFacts(printId, { name: "  ", note: null, failed: false }));
    expect(edited).toEqual([
      { entity: "print", entityId: printId, action: "print-update", summary: "Print changed: Unnamed print", source: "ui", actor: null },
    ]);
  });

  it("an edit of a print and the merge of prints", () => {
    const s = newSpool();
    const p1 = addPrintEntry({ name: "First", at: "2026-06-04T10:00:00.000Z", lines: [{ spoolId: s.id, usedG: 1 }] });
    const p2 = addPrintEntry({ name: "Second", at: "2026-06-05T10:00:00.000Z", lines: [{ spoolId: s.id, usedG: 2 }] });
    const p3 = addPrintEntry({ name: "Third", at: "2026-06-06T10:00:00.000Z", lines: [{ spoolId: s.id, usedG: 3 }] });
    expect(wrote(() => updateListedPrintFacts(p1, { name: "First v2", note: "n", failed: false }))).toEqual([
      { entity: "print", entityId: p1, action: "print-update", summary: "Print changed: First v2", source: "ui", actor: null },
    ]);
    expect(wrote(() => mergeListedPrints(p1, [p2]))).toEqual([
      { entity: "print", entityId: p1, action: "print-merge", summary: "1 print merged into: First v2", source: "ui", actor: null },
    ]);
    expect(wrote(() => mergeListedPrints(p1, [p3, p3]))[0].summary).toBe("1 print merged into: First v2");
    // nothing to merge: nothing logged
    expect(wrote(() => mergeListedPrints(p1, [p1]))).toEqual([]);
  });

  it("an edit of a print that does not exist writes no row", () => {
    const mark = lastId();
    expect(() => updateListedPrintFacts(999999, { name: "x", note: null, failed: false })).toThrow();
    expect(since(mark)).toEqual([]);
  });

  it("the printer and the dryer: saved, saved again, partly changed, removed; removing nothing logs nothing", () => {
    clearPrinter();
    clearDryer();
    const saved = wrote(() => savePrinter({ name: "Model-A" }));
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      entity: "equipment",
      action: "printer-save",
      summary: "Printer profile saved",
      source: "ui",
      actor: null,
    });
    const printerId = saved[0].entityId;
    expect(printerId).not.toBeNull();
    // the second save updates the same profile, and the log names the same id
    expect(wrote(() => savePrinter({ name: "Model-B" }))[0]).toMatchObject({ action: "printer-save", entityId: printerId });
    expect(wrote(() => patchPrinter({ name: "Model-C" }))).toHaveLength(1);
    expect(wrote(() => clearPrinter())).toEqual([
      { entity: "equipment", entityId: printerId, action: "printer-clear", summary: "Printer profile removed", source: "ui", actor: null },
    ]);
    expect(wrote(() => clearPrinter())).toEqual([]);

    expect(wrote(() => saveDryer({ name: "Dryer-A" }))[0]).toMatchObject({ action: "dryer-save", summary: "Dryer profile saved" });
    expect(wrote(() => clearDryer())[0]).toMatchObject({ action: "dryer-clear", summary: "Dryer profile removed" });
    expect(wrote(() => clearDryer())).toEqual([]);
  });

  it("an all-empty printer save removes the profile and logs the removal, not a save", () => {
    clearPrinter();
    savePrinter({ name: "Model-A" });
    const rows = wrote(() => savePrinter({}));
    expect(rows.map((r) => r.action)).toEqual(["printer-clear"]);
  });

  it("a refused equipment save writes no row", () => {
    const mark = lastId();
    expect(() => savePrinter({ maxNozzleC: "9999" })).toThrow();
    expect(since(mark)).toEqual([]);
  });

  it("the low-stock limit, with its value; a refused value writes no row", () => {
    expect(wrote(() => saveLowStockG("120"))).toEqual([
      { entity: "settings", entityId: null, action: "low-stock", summary: "Low-stock limit set to 120 g", source: "ui", actor: null },
    ]);
    const mark = lastId();
    expect(() => saveLowStockG("nope")).toThrow();
    expect(since(mark)).toEqual([]);
  });

  it("the catalogue settings: the state is logged, the address is not; a refused address writes no row", () => {
    const rows = wrote(() => saveCatalogSettings({ address: "https://catalog.example/data", enabled: true }));
    expect(rows).toEqual([
      { entity: "settings", entityId: null, action: "catalog", summary: "Catalogue settings saved, search on", source: "ui", actor: null },
    ]);
    expect(JSON.stringify(rows)).not.toContain("catalog.example");
    expect(wrote(() => saveCatalogSettings({ address: "https://catalog.example/data", enabled: false }))[0].summary).toBe(
      "Catalogue settings saved, search off",
    );
    const mark = lastId();
    expect(() => saveCatalogSettings({ address: "not an address", enabled: true })).toThrow();
    expect(since(mark)).toEqual([]);
  });

  it("the system currency: logged when it changes, not when the same value is saved again", () => {
    expect(wrote(() => setSystemCurrency("EUR"))).toEqual([
      { entity: "settings", entityId: null, action: "currency", summary: "System currency set to EUR", source: "ui", actor: null },
    ]);
    expect(wrote(() => setSystemCurrency("EUR"))).toEqual([]);
    const mark = lastId();
    expect(() => setSystemCurrency("XYZ")).toThrow();
    expect(since(mark)).toEqual([]);
  });

  it("the advanced values: logged without the values; a refused set writes no row", () => {
    const ok = { cache_ttl_hours: "24", fit_reserve_c: "10", fit_hard_ease: "2", upload_max_mib: "10" };
    const rows = wrote(() => saveAdvancedValues(ok as never));
    expect(rows.map((r) => [r.entity, r.action, r.summary])).toEqual([["settings", "advanced", "Advanced values saved"]]);
    const mark = lastId();
    expect(() => saveAdvancedValues({ ...ok, upload_max_mib: "99" } as never)).toThrow();
    expect(since(mark)).toEqual([]);
  });

  it("the drying thresholds: saved and reset", () => {
    expect(wrote(() => saveDryingThresholds({ low: "30", medium: "20", high: "10", very_high: "5" }))[0]).toMatchObject({
      entity: "settings",
      action: "drying",
      summary: "Drying thresholds saved",
    });
    expect(wrote(() => clearDryingThresholds())[0]).toMatchObject({ action: "drying", summary: "Drying thresholds reset to the defaults" });
    const mark = lastId();
    expect(() => saveDryingThresholds({ low: "0", medium: "", high: "", very_high: "" })).toThrow();
    expect(since(mark)).toEqual([]);
  });

  it("the demo: one row for the load (besides the profile rows it already had) and one for the removal", () => {
    removeDemo();
    const loaded = wrote(() => loadDemo());
    expect(loaded.filter((r) => r.action === "demo-load")).toEqual([
      { entity: "system", entityId: null, action: "demo-load", summary: "Demo data loaded", source: "ui", actor: null },
    ]);
    // the demo notes and sources are part of the load: they write no row of their own
    expect(loaded.some((r) => r.action === "note-add" || r.action === "source-add")).toBe(false);
    // loading again does nothing, so it logs nothing
    expect(wrote(() => loadDemo())).toEqual([]);
    const removed = wrote(() => removeDemo());
    expect(removed.filter((r) => r.action === "demo-remove")).toEqual([
      { entity: "system", entityId: null, action: "demo-remove", summary: "Demo data removed", source: "ui", actor: null },
    ]);
    // nothing left to remove: a second removal writes no row
    expect(wrote(() => removeDemo())).toEqual([]);
  });
});

describe("the source filter of the Data page", () => {
  it("only ui, mcp and rest are sources; anything else is no filter", () => {
    expect(AUDIT_SOURCES).toEqual(["ui", "mcp", "rest"]);
    for (const s of AUDIT_SOURCES) expect(parseAuditSource(s)).toBe(s);
    for (const bad of [undefined, null, "", "UI", "web", "mcp,rest", ["mcp"], 3]) expect(parseAuditSource(bad)).toBeNull();
  });

  it("the list and the count use the same filter: a page of the list never disagrees with the total", async () => {
    const pid = newProfile();
    await call("profile_note_add", { profile_id: pid, body: "n1" }, mcp);
    await call("profile_note_add", { profile_id: pid, body: "n2" }, rest);
    await call("profile_note_add", { profile_id: pid, body: "n3" }, rest);
    addNote(pid, { body: "typed", notedAt: "2026-06-01" });
    const total = countAuditEvents();
    const all = listAuditEvents({ limit: 100000, offset: 0 });
    expect(all).toHaveLength(total);
    let sum = 0;
    for (const source of AUDIT_SOURCES) {
      const n = countAuditEvents({ source });
      const rows = listAuditEvents({ limit: 100000, offset: 0, source });
      expect(rows).toHaveLength(n);
      expect(rows.every((r) => r.source === source)).toBe(true);
      sum += n;
    }
    expect(sum).toBe(total);
    expect(countAuditEvents({ source: "rest" })).toBeGreaterThanOrEqual(2);
    expect(countAuditEvents({ source: null })).toBe(total);
  });

  it("paging a filtered list: the offset and the limit apply after the filter", async () => {
    const pid = newProfile();
    for (const n of [1, 2, 3, 4]) await call("profile_note_add", { profile_id: pid, body: `p${n}` }, rest);
    const mine = countAuditEvents({ source: "rest", actor: "agent-b" });
    expect(mine).toBeGreaterThanOrEqual(4);
    const first = listAuditEvents({ limit: 2, offset: 0, source: "rest", actor: "agent-b" });
    const second = listAuditEvents({ limit: 2, offset: 2, source: "rest", actor: "agent-b" });
    expect(first).toHaveLength(2);
    expect(second).toHaveLength(2);
    expect(first[1].id).toBeGreaterThan(second[0].id);
    expect([...first, ...second].every((r) => r.source === "rest" && r.actor === "agent-b")).toBe(true);
  });

  it("the actor filter narrows within a source and never matches another actor", async () => {
    const pid = newProfile();
    await call("profile_note_add", { profile_id: pid, body: "x" }, { source: "mcp", actor: "agent-c" });
    expect(countAuditEvents({ source: "mcp", actor: "agent-c" })).toBe(1);
    expect(countAuditEvents({ source: "mcp", actor: "agent-zz" })).toBe(0);
    expect(countAuditEvents({ source: "rest", actor: "agent-c" })).toBe(0);
  });
});
