import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { createApiToken } from "@/server/api-tokens/store";
import { saveRestEnabled } from "@/server/app-settings";
import { CAPABILITIES, execute, getCapability } from "@/server/capabilities";
import { inputJsonSchema } from "@/server/capabilities/describe";
import { ERROR_CODES } from "@/server/error-codes";
import { exportProfilesCsv } from "@/server/export";
import { EXPOSED_DESTRUCTIVE_TOOLS, exposedTools, handleMcpMessage, type McpContext } from "@/server/mcp/protocol";
import { handleRestRequest } from "@/server/rest/endpoint";
import { createProfile } from "@/server/profiles";
import { dump } from "./capabilities-read-helpers";
import { newSpool } from "./capabilities-helpers";
import { profile } from "./helpers";

// The destructive tools an agent may call: all 14 of the registry, each with `confirm: true` or nothing. Generated from the registry,
// so a destructive capability that is added has to be named here (the list is pinned by name, and every one needs a setup). For EACH
// tool, on BOTH channels: without confirm, with confirm false, and with a confirm that is not a boolean, the answer is confirm_required
// (or invalid_input) and the database is byte for byte what it was (no row, no log line); with confirm true the call is carried out and the
// log line of the removal names the channel and the token. The text of the refusal is checked in confirm-text.test.ts.

const PINNED = [
  "document_delete",
  "data_import",
  "demo_remove",
  "print_merge",
  "profile_delete",
  "profile_note_delete",
  "profile_source_delete",
  "profile_print_profile_delete",
  "purchase_delete",
  "spool_delete",
  "equipment_printer_clear",
  "equipment_dryer_clear",
  "equipment_dryer_delete",
  "equipment_drying_thresholds_reset",
  "location_delete",
  "location_bag_open",
];

const HOST = "127.0.0.1:3210";
const token = createApiToken("agent-a");
const ctx: McpContext = { source: "mcp", actor: "agent-a", tokenId: token.id, tools: exposedTools() };
let rpcId = 0;
let seq = 0;

beforeAll(async () => {
  saveRestEnabled(true);
  // the first authenticated call writes the token's last use (at most once in a while); do it now, so the byte-for-byte comparison
  // of the database below sees only what a destructive call itself would write
  await overRest("spool_list", {});
});

/** A setup call as the interface-free core would make it; a refusal throws. */
const setup = async (name: string, input: unknown = {}) => {
  const r = await execute(getCapability(name)!, input, { source: "mcp", actor: "setup" });
  if (!r.ok) throw new Error(`${name}: ${JSON.stringify(r.error)}`);
  return r.value as Record<string, unknown>;
};

/** A call over MCP: the answer is an error result or a value. */
async function overMcp(name: string, args: Record<string, unknown>) {
  const r = await handleMcpMessage(
    { jsonrpc: "2.0", id: ++rpcId, method: "tools/call", params: { name: `filament_${name}`, arguments: args } },
    ctx,
  );
  if (!r || !("result" in r)) return { ok: false, code: "rpc_error", text: JSON.stringify(r) };
  const res = r.result as { content: { text: string }[]; isError: boolean };
  // a clear or a reset answers null: nothing to read an error from
  const body = JSON.parse(res.content[0]!.text) as { error?: { code: string; message: string } } | null;
  return { ok: !res.isError, code: body?.error?.code ?? "", text: res.content[0]!.text };
}

/** A call over REST: every destructive tool is a POST. */
async function overRest(name: string, args: Record<string, unknown>) {
  const r = await handleRestRequest(
    new Request(`http://${HOST}/api/v1/${name}`, {
      method: "POST",
      headers: { host: HOST, authorization: `Bearer ${token.token}` },
      body: JSON.stringify(args),
    }),
    name,
  );
  const text = await r.text();
  // a clear or a reset answers null: nothing to read an error from
  const body = JSON.parse(text) as { error?: { code: string } } | null;
  return { ok: r.status === 200, code: body?.error?.code ?? "", status: r.status, text };
}

const db = getDb();
const S = schema;
const mkProfile = () => createProfile(profile({ manufacturer: "Acme", productName: `Tool ${++seq}`, sku: `DT-${++seq}` }));

/** One fixture per tool: its fresh arguments, and a check that the effect of the call is there. */
type Fixture = { args: Record<string, unknown>; done: () => boolean };
const FIXTURES: Record<string, () => Promise<Fixture>> = {
  document_delete: async () => {
    const pid = mkProfile();
    db.insert(S.documents)
      .values({ profileId: pid, kind: "tds", originalName: "sheet.pdf", storedName: "x1.pdf", mime: "application/pdf", sizeBytes: 10 })
      .run();
    const doc = db.select().from(S.documents).where(eq(S.documents.profileId, pid)).get()!;
    return {
      args: { profile_id: pid, document_id: doc.id },
      done: () => db.select().from(S.documents).where(eq(S.documents.id, doc.id)).all().length === 0,
    };
  },
  data_import: async () => {
    // a profile that exists, exported to CSV, then deleted: the import brings it back
    const pid = mkProfile();
    const sku = db.select().from(S.materialProfiles).where(eq(S.materialProfiles.id, pid)).get()!.sku!;
    const content = exportProfilesCsv();
    await setup("profile_delete", { profile_id: pid, confirm: true });
    expect(db.select().from(S.materialProfiles).where(eq(S.materialProfiles.sku, sku)).all()).toHaveLength(0);
    return {
      args: { file_name: "profiles.csv", content },
      done: () => db.select().from(S.materialProfiles).where(eq(S.materialProfiles.sku, sku)).all().length === 1,
    };
  },
  demo_remove: async () => {
    await setup("demo_load");
    const demo = () => db.select().from(S.materialProfiles).where(eq(S.materialProfiles.isDemo, true)).all().length;
    expect(demo()).toBeGreaterThan(0);
    return { args: {}, done: () => demo() === 0 };
  },
  print_merge: async () => {
    const s = newSpool();
    const add = async (name: string) =>
      (await setup("print_add", { name, at: "2026-06-02", lines: [{ spool_code: s.code, used_g: 5 }] })).id as number;
    const target = await add("Target");
    const source = await add("Source");
    return {
      args: { target_print_id: target, source_print_ids: [source] },
      done: () => db.select().from(S.prints).where(eq(S.prints.id, source)).all().length === 0,
    };
  },
  profile_delete: async () => {
    const pid = mkProfile();
    return {
      args: { profile_id: pid },
      done: () => db.select().from(S.materialProfiles).where(eq(S.materialProfiles.id, pid)).all().length === 0,
    };
  },
  profile_note_delete: async () => {
    const pid = mkProfile();
    db.insert(S.notes).values({ profileId: pid, body: "a note", notedAt: "2026-05-01" }).run();
    const note = db.select().from(S.notes).where(eq(S.notes.profileId, pid)).get()!;
    return {
      args: { profile_id: pid, note_id: note.id },
      done: () => db.select().from(S.notes).where(eq(S.notes.id, note.id)).all().length === 0,
    };
  },
  profile_source_delete: async () => {
    const pid = mkProfile();
    db.insert(S.sources).values({ profileId: pid, sourceType: "own", title: "Spec page" }).run();
    const source = db.select().from(S.sources).where(eq(S.sources.profileId, pid)).get()!;
    return {
      args: { profile_id: pid, source_id: source.id },
      done: () => db.select().from(S.sources).where(eq(S.sources.id, source.id)).all().length === 0,
    };
  },
  profile_print_profile_delete: async () => {
    const pid = mkProfile();
    db.insert(S.printProfiles).values({ profileId: pid, name: "Fast" }).run();
    const pp = db
      .select()
      .from(S.printProfiles)
      .where(and(eq(S.printProfiles.profileId, pid), eq(S.printProfiles.name, "Fast")))
      .get()!;
    return {
      args: { profile_id: pid, print_profile_id: pp.id },
      done: () => db.select().from(S.printProfiles).where(eq(S.printProfiles.id, pp.id)).all().length === 0,
    };
  },
  purchase_delete: async () => {
    const pid = mkProfile();
    const bought = await setup("purchase_create", {
      purchased_at: "2026-05-01",
      seller: "Shop A",
      items: [{ profile_id: pid, quantity: 1, unit_price: 20 }],
    });
    const id = bought.purchaseId as number;
    return { args: { purchase_id: id }, done: () => db.select().from(S.purchases).where(eq(S.purchases.id, id)).all().length === 0 };
  },
  spool_delete: async () => {
    const s = newSpool();
    return { args: { spool_code: s.code }, done: () => db.select().from(S.spools).where(eq(S.spools.id, s.id)).all().length === 0 };
  },
  equipment_printer_clear: async () => {
    await setup("equipment_printer_save", { name: "Printer A", max_nozzle_c: 300 });
    const has = () => db.select().from(S.printerProfiles).where(eq(S.printerProfiles.active, true)).all().length;
    expect(has()).toBe(1);
    return { args: {}, done: () => has() === 0 };
  },
  equipment_dryer_clear: async () => {
    await setup("equipment_dryer_save", { name: "Dryer A", max_c: 70 });
    const has = () => db.select().from(S.dryerProfiles).where(eq(S.dryerProfiles.active, true)).all().length;
    expect(has()).toBe(1);
    return { args: {}, done: () => has() === 0 };
  },
  equipment_dryer_delete: async () => {
    await setup("equipment_dryer_save", { name: "Dryer A", max_c: 70 });
    const [row] = db.select({ id: S.dryerProfiles.id }).from(S.dryerProfiles).all();
    const id = row!.id;
    return { args: { dryer_id: id }, done: () => db.select().from(S.dryerProfiles).where(eq(S.dryerProfiles.id, id)).all().length === 0 };
  },
  equipment_drying_thresholds_reset: async () => {
    await setup("equipment_drying_thresholds_save", { low: 41, medium: 42, high: 43, very_high: 44 });
    const stored = () =>
      db
        .select()
        .from(S.settings)
        .all()
        .filter((r) => /drying/i.test(r.key)).length;
    expect(stored()).toBeGreaterThan(0);
    return { args: {}, done: () => stored() === 0 };
  },
  location_delete: async () => {
    const saved = await setup("location_save", { name: `Empty ${++seq}`, kind: "box" });
    const id = (saved.location as { id: number }).id;
    return { args: { location_id: id }, done: () => db.select().from(S.locations).where(eq(S.locations.id, id)).all().length === 0 };
  },
  location_bag_open: async () => {
    const saved = await setup("location_save", { name: `Bag ${++seq}`, kind: "vacbag" });
    const id = (saved.location as { id: number }).id;
    return { args: { location_id: id }, done: () => db.select().from(S.locations).where(eq(S.locations.id, id)).all().length === 0 };
  },
};

const registry = CAPABILITIES.filter((c) => c.kind === "destructive").map((c) => c.name);

describe("the destructive tools are exposed, all of them, by name", () => {
  it("the pinned list, the exposed list and the destructive capabilities of the registry are the same set", () => {
    expect([...EXPOSED_DESTRUCTIVE_TOOLS]).toEqual(PINNED);
    expect([...registry].sort()).toEqual([...PINNED].sort());
    expect(Object.keys(FIXTURES).sort()).toEqual([...PINNED].sort());
    const names = exposedTools().map((c) => c.name);
    for (const n of PINNED) expect(names, n).toContain(n);
    expect(new Set(names).size).toBe(names.length);
  });

  it("each says what it is on the list of the endpoint: destructive, not read-only, and `confirm` in its input", () => {
    for (const name of PINNED) {
      const cap = getCapability(name)!;
      expect(cap.annotations, name).toMatchObject({ readOnlyHint: false, destructiveHint: true });
      // idempotent only where the registry says a repeat leaves the same state: a deleted spool is still deleted, and a repeated
      // dryer delete finds no dryer with that id and changes nothing
      expect(cap.annotations.idempotentHint, name).toBe(name === "spool_delete" || name === "equipment_dryer_delete");
      const props = (inputJsonSchema(cap).properties ?? {}) as Record<string, unknown>;
      expect(props.confirm, name).toBeDefined();
      expect(cap.clientRef, `${name} has no client_ref`).toBeFalsy();
    }
  });
});

for (const [channel, call] of [
  ["MCP", overMcp],
  ["REST", overRest],
] as const) {
  describe(`${channel}: every destructive tool, without confirm nothing is written, with confirm it is carried out`, () => {
    for (const name of PINNED) {
      it(`${name}: confirm missing, false or not a boolean changes nothing at all; confirm true does it, and the log names the channel and the token`, async () => {
        const f = await FIXTURES[name]!();
        const before = dump();

        const missing = await call(name, f.args);
        expect(missing.ok, `${name} was carried out without confirm`).toBe(false);
        expect(missing.code).toBe("confirm_required");
        if ("status" in missing) expect(missing.status).toBe(ERROR_CODES.confirm_required);
        expect(dump(), `${name} wrote something without confirm`).toBe(before);

        const no = await call(name, { ...f.args, confirm: false });
        expect(no.code).toBe("confirm_required");
        expect(dump(), `${name} wrote something with confirm false`).toBe(before);

        for (const odd of ["true", 1, "yes", null]) {
          const bad = await call(name, { ...f.args, confirm: odd });
          expect(bad.ok, `${name} accepted confirm ${JSON.stringify(odd)}`).toBe(false);
          expect(bad.code).toBe("invalid_input");
        }
        expect(dump(), `${name} wrote something with a confirm that is not true`).toBe(before);
        expect(f.done(), `${name}: the effect was there before the call`).toBe(false);

        const logged = db.select().from(S.auditEvents).all().length;
        const yes = await call(name, { ...f.args, confirm: true });
        expect(yes.ok, `${name} with confirm: ${yes.text}`).toBe(true);
        expect(f.done(), `${name}: no effect after confirm true`).toBe(true);
        const rows = db.select().from(S.auditEvents).all().slice(logged);
        expect(rows.length, `${name} left no log line`).toBeGreaterThan(0);
        for (const r of rows) {
          expect(r.source, name).toBe(channel === "MCP" ? "mcp" : "rest");
          expect(r.actor, name).toBe("agent-a");
        }
      });
    }
  });
}

// A retry after a lost answer: the second call removes nothing more. Where the thing is gone it is refused with not_found, where there
// is no entity to find (a purchase that is gone, a demo set, a profile of the equipment, an import that skips what it has) it answers
// without an error and the database holds what the first call left. The operations chapter says exactly this, so it is pinned here.
const REPEAT: Record<string, string> = {
  document_delete: "not_found",
  data_import: "ok",
  demo_remove: "ok",
  print_merge: "not_found",
  profile_delete: "not_found",
  profile_note_delete: "not_found",
  profile_source_delete: "not_found",
  profile_print_profile_delete: "not_found",
  purchase_delete: "not_found",
  spool_delete: "not_found",
  equipment_printer_clear: "ok",
  equipment_dryer_clear: "ok",
  equipment_dryer_delete: "not_found",
  equipment_drying_thresholds_reset: "ok",
  location_delete: "not_found",
  location_bag_open: "not_found",
};

describe("a repeated call with confirm true removes nothing more", () => {
  it("the table names every destructive tool", () => {
    expect(Object.keys(REPEAT).sort()).toEqual([...PINNED].sort());
  });

  for (const name of PINNED) {
    it(`${name}: the first call does it, the repeat answers ${REPEAT[name] === "ok" ? "without an error" : REPEAT[name]} and leaves the state`, async () => {
      const f = await FIXTURES[name]!();
      expect((await overMcp(name, { ...f.args, confirm: true })).ok).toBe(true);
      const after = dump();
      const second = await overMcp(name, { ...f.args, confirm: true });
      expect(second.ok ? "ok" : second.code, name).toBe(REPEAT[name]);
      // the data is what the first call left. Not counted: the log (the repeat is a call too) and the search index, which is derived
      // from the data and rebuilt after a removal, so its internal tables move while no entity does
      const entityTables = (d: string) =>
        Object.fromEntries(
          (JSON.parse(d) as [string, unknown][])
            .filter(([t]) => t !== "audit_events" && !t.startsWith("search_index"))
            .map(([t, r]) => [t, JSON.stringify(r)]),
        );
      const was = entityTables(after);
      const now = entityTables(dump());
      expect(
        Object.keys(was).filter((t) => was[t] !== now[t]),
        `${name}: tables the repeat changed`,
      ).toEqual([]);
      expect(f.done(), `${name}: the effect is gone after the repeat`).toBe(true);
    });
  }
});

// A MISSING ID. A destructive tool that names an entity by an id answers `not_found` for an id that is not there, even with confirm: true:
// nothing is deleted and not one row is written to the change log (a success with a log line about a deletion that never happened would
// be a false record). The guard is drawn from the registry: every destructive tool is either in the table below, with calls that really
// name a missing id, or among the exceptions with the reason it has no id to miss. A destructive tool that is new is in neither, and the
// first test fails; a tool among the exceptions that takes an id fails the second.
const GONE = 987_654;
const ofProfile = (field: string) => () => [
  { profile_id: GONE, [field]: GONE },
  { profile_id: mkProfile(), [field]: GONE },
];
const MISSING_ID: Record<string, () => Record<string, unknown>[]> = {
  spool_delete: () => [{ spool_code: "FC-9999" }],
  purchase_delete: () => [{ purchase_id: GONE }],
  equipment_dryer_delete: () => [{ dryer_id: GONE }],
  profile_delete: () => [{ profile_id: GONE }],
  profile_note_delete: ofProfile("note_id"),
  profile_source_delete: ofProfile("source_id"),
  profile_print_profile_delete: ofProfile("print_profile_id"),
  // a document of another profile is not found either: the profile id is part of the address
  document_delete: ofProfile("document_id"),
  print_merge: () => [{ target_print_id: GONE, source_print_ids: [GONE + 1] }],
  location_delete: () => [{ location_id: GONE }],
  location_bag_open: () => [{ location_id: GONE }],
};
const NO_ID: Record<string, string> = {
  data_import: "takes the text of a file, not an id: there is no entity to miss",
  demo_remove: "takes no id: it removes the demo set, and with none loaded there is nothing to remove",
  equipment_printer_clear: "takes no id: it puts the one printer setting back to its default",
  equipment_dryer_clear: "takes no id: it puts the one dryer setting back to its default",
  equipment_drying_thresholds_reset: "takes no id: it puts the drying thresholds back to their defaults",
};
/**
 * Every table of the dump but the search index: the index is derived from the data and rebuilt by a delete of the profile family even
 * when it removed nothing, so its internal tables move while no entity and no log line does. The change log IS in the comparison.
 */
const withoutIndex = (d: string) => JSON.stringify((JSON.parse(d) as [string, unknown][]).filter(([t]) => !t.startsWith("search_index")));
/** A field that names an entity: an id, a list of ids or a code. */
const addressFields = (name: string) =>
  Object.keys((inputJsonSchema(getCapability(name)!).properties ?? {}) as Record<string, unknown>).filter((k) =>
    /(_id|_ids|_code)$/.test(k),
  );

describe("a missing id is not_found and writes nothing: the guard over the registry", () => {
  it("every destructive tool of the registry is in the table of missing ids or among the exceptions, once", () => {
    const listed = [...Object.keys(MISSING_ID), ...Object.keys(NO_ID)];
    expect(new Set(listed).size, "a tool is listed twice").toBe(listed.length);
    expect([...listed].sort()).toEqual([...registry].sort());
    expect(registry).toHaveLength(16);
  });

  it("the tools of the table take an address, and the exceptions take none (a tool with an id cannot hide among them)", () => {
    for (const name of Object.keys(MISSING_ID)) expect(addressFields(name), `${name} has no id field`).not.toEqual([]);
    for (const name of Object.keys(NO_ID)) expect(addressFields(name), `${name} takes an id: it belongs in the table`).toEqual([]);
  });
});

for (const [channel, call] of [
  ["MCP", overMcp],
  ["REST", overRest],
] as const) {
  describe(`${channel}: a destructive tool with confirm true and an id that is not there`, () => {
    for (const name of Object.keys(MISSING_ID)) {
      it(`${name}: not_found, and the database (the change log too) is byte for byte what it was`, async () => {
        for (const args of MISSING_ID[name]!()) {
          const before = withoutIndex(dump());
          const r = await call(name, { ...args, confirm: true });
          expect(r.ok, `${name} ${JSON.stringify(args)} was carried out: ${r.text}`).toBe(false);
          expect(r.code, name).toBe("not_found");
          if ("status" in r) expect(r.status).toBe(ERROR_CODES.not_found);
          expect(withoutIndex(dump()), `${name} ${JSON.stringify(args)} wrote something`).toBe(before);
        }
      });
    }
  });
}
