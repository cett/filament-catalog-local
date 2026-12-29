import { beforeAll, describe, expect, it, vi } from "vitest";
import { getSqlite } from "@/db/client";
import { createApiToken } from "@/server/api-tokens/store";
import { saveRestEnabled } from "@/server/app-settings";
import { getCapability } from "@/server/capabilities";
import { toInputJsonSchema } from "@/server/capabilities/json-schema";
import { createLocation } from "@/server/locations";
import { exposedTools, handleMcpMessage } from "@/server/mcp/protocol";
import { handleRestRequest } from "@/server/rest/endpoint";
import { addSpoolEvent, createPurchase } from "@/server/stock";
import { newSpool, profileState, spoolState } from "./capabilities-helpers";

// The two channels are projections of ONE registry: the same call, on the same stored data, gives the same answer on MCP and on REST,
// and the same call on two equal states leaves the same state behind. Every exposed read is compared (so a read added later without
// an argument here fails the test), and the writers that agents use every day are compared by what they answer and what they store.

const HOST = "127.0.0.1:3210";
let token: string;
let tokenId: number;
beforeAll(() => {
  saveRestEnabled(true);
  const made = createApiToken("agent-a");
  token = made.token;
  tokenId = made.id;
});

const viaRest = async (name: string, args: Record<string, unknown> = {}) => {
  const cap = getCapability(name)!;
  const get = cap.method === "GET";
  const query = get ? "?" + new URLSearchParams(Object.entries(args).map(([k, v]) => [k, String(v)])).toString() : "";
  const r = await handleRestRequest(
    new Request(`http://${HOST}/api/v1/${name}${query}`, {
      method: cap.method,
      headers: { host: HOST, authorization: `Bearer ${token}` },
      body: get ? undefined : JSON.stringify(args),
    }),
    name,
  );
  return { ok: r.status === 200, status: r.status, text: await r.text() };
};

let rpcId = 0;
const viaMcp = async (name: string, args: Record<string, unknown> = {}) => {
  const r = (await handleMcpMessage(
    { jsonrpc: "2.0", id: ++rpcId, method: "tools/call", params: { name: `filament_${name}`, arguments: args } },
    { source: "mcp", actor: "agent-a", tokenId, tools: exposedTools() },
  )) as { result: { content: { text: string }[]; isError: boolean } };
  return { ok: !r.result.isError, text: r.result.content[0]!.text };
};

/** The seed the reads need: a spool with events, a print on it, a purchase. */
function seed() {
  const s = newSpool({ initialWeightG: 1000 });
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
  const purchase = createPurchase({
    purchasedAt: "2026-08-01",
    seller: "Shop A",
    sellerUrl: null,
    orderReference: null,
    currency: "HUF",
    shippingTotal: null,
    discountTotal: null,
    orderTotal: 1000,
    sourceKind: "manual",
    sourceReference: null,
    notes: null,
    receivedAt: null,
    location: null,
    items: [{ profileId: s.pid, variant: null, quantity: 2, unitPrice: 500, shippingShare: null, discountShare: null }],
  } as never);
  return { ...s, purchaseId: (purchase as { purchaseId: number }).purchaseId };
}

describe("every exposed read answers the same on both channels", () => {
  it("the REST body is, byte for byte, the text of the MCP result, for every read of the exposed set", async () => {
    const s = seed();
    const print = await viaMcp("print_add", { name: "Bracket", at: "2026-06-02", lines: [{ spool_code: s.code, used_g: 5 }] });
    const printId = (JSON.parse(print.text) as { id: number }).id;
    // the label read answers only with a saved address
    expect((await viaMcp("settings_label_base_url_save", { label_base_url: `http://${HOST}` })).ok).toBe(true);
    // the arguments a read needs; a read with a required field and no entry here fails the test below
    const args: Record<string, Record<string, unknown>> = {
      spool_get: { spool_code: s.code },
      location_label: { spool_code: s.code },
      location_get: { location_id: createLocation({ name: "Shelf A", kind: "shelf" }).id },
      spool_move_history: { spool_code: s.code },
      profile_get: { profile_id: s.pid },
      print_get: { print_id: printId },
      print_cost_recalc_preview: { print_id: printId },
      purchase_get: { purchase_id: s.purchaseId },
      // a read with a body (a POST): the complete replacement of the purchase, every field named
      purchase_update_preview: {
        purchase_id: s.purchaseId,
        purchased_at: "2026-08-01",
        seller: "Shop B",
        seller_url: null,
        order_reference: null,
        shipping_total: null,
        discount_total: null,
        order_total: 1200,
        notes: null,
        received_at: null,
        location: null,
        items: [{ id: null, profile_id: s.pid, variant: null, quantity: 2, unit_price: 600, shipping_share: null, discount_share: null }],
      },
      profile_field_values: { field: "manufacturer" },
      purchase_suggestions: { kind: "sellers" },
      spool_event_preview: { spool_code: s.code, change: "add", type: "note", at: "2026-05-01", note: "n" },
    };
    const reads = exposedTools().filter((c) => c.kind === "read");
    expect(reads.length).toBeGreaterThan(10);
    for (const cap of reads) {
      // describe differs by its tool_prefix field on purpose (MCP: "filament_", REST: ""): its parity is pinned in rest-openapi.test.ts
      if (cap.name === "describe") continue;
      const required = ((toInputJsonSchema(cap.input) as { required?: string[] }).required ?? []).filter((f) => f !== "confirm");
      if (required.length > 0) expect(args[cap.name], `${cap.name} needs arguments (${required.join(", ")}) in this test`).toBeDefined();
      const a = args[cap.name] ?? {};
      const [m, r] = [await viaMcp(cap.name, a), await viaRest(cap.name, a)];
      expect(m.ok, `${cap.name} over MCP: ${m.text}`).toBe(true);
      expect(r.status, `${cap.name} over REST: ${r.text}`).toBe(200);
      expect(r.text, cap.name).toBe(m.text);
    }
    // not vacuous: the answers carry the seeded data
    expect((await viaRest("spool_get", { spool_code: s.code })).text).toContain(s.code);
  });

  it("a refusal is the same refusal: the code and the message of the MCP text are the error of the REST body", async () => {
    const m = await viaMcp("spool_get", { spool_code: "NO-SUCH" });
    const r = await viaRest("spool_get", { spool_code: "NO-SUCH" });
    expect(m.ok).toBe(false);
    expect(r.status).toBe(404);
    expect(JSON.parse(r.text)).toEqual(JSON.parse(m.text));
  });
});

describe("a call with no value", () => {
  it("is the JSON null on both channels (not a missing body, not an empty object)", async () => {
    const run = vi.spyOn(getCapability("spool_list")!, "run").mockReturnValue(undefined);
    try {
      const m = await viaMcp("spool_list");
      const r = await viaRest("spool_list");
      expect(m.text).toBe("null");
      expect(r.status).toBe(200);
      expect(r.text).toBe("null");
    } finally {
      run.mockRestore();
    }
  });
});

describe("the writers of every day do the same on both channels", () => {
  /** An answer with what differs between two equal runs taken out: the row ids and the spool code. */
  const norm = (text: string, code: string): unknown => {
    const strip = (v: unknown): unknown => {
      if (Array.isArray(v)) return v.map(strip);
      if (v === null || typeof v !== "object") return v;
      return Object.fromEntries(
        Object.entries(v as Record<string, unknown>)
          .filter(([k]) => !/^(id|profileId|profile_id|print_id|event_id|fingerprint)$/.test(k))
          .map(([k, x]) => [k, strip(x)]),
      );
    };
    return strip(JSON.parse(text.split(code).join("<code>")));
  };

  /** Two equal spools: the first is changed over MCP, the second over REST, by the same call. */
  async function pair(build: (code: string, ids: { spoolId: number; pid: number }) => [string, Record<string, unknown>]) {
    const make = () => {
      const s = newSpool({ initialWeightG: 1000 });
      addSpoolEvent(s.id, {
        type: "measure",
        at: "2026-04-01",
        remainingG: 900,
        usedG: null,
        isEstimate: false,
        dryTempC: null,
        dryHours: null,
        newStatus: null,
        note: null,
        printNote: null,
        printFailed: false,
      } as never);
      return s;
    };
    const [a, b] = [make(), make()];
    const [nameA, argsA] = build(a.code, { spoolId: a.id, pid: a.pid });
    const [nameB, argsB] = build(b.code, { spoolId: b.id, pid: b.pid });
    const m = await viaMcp(nameA, argsA);
    const r = await viaRest(nameB, argsB);
    expect(m.ok, `${nameA} over MCP: ${m.text}`).toBe(true);
    expect(r.status, `${nameB} over REST: ${r.text}`).toBe(200);
    expect(norm(r.text, b.code)).toEqual(norm(m.text, a.code));
    expect(spoolState(b.id)).toEqual(spoolState(a.id));
    // not vacuous: the call changed something
    return { a, b, m, r };
  }

  it("print_add", async () => {
    const { a } = await pair((code) => ["print_add", { name: "Bracket", at: "2026-06-02", lines: [{ spool_code: code, used_g: 5 }] }]);
    expect(spoolState(a.id).events.length).toBeGreaterThan(1);
  });

  it("spool_event_add", async () => {
    const { a } = await pair((code) => ["spool_event_add", { spool_code: code, type: "note", at: "2026-05-01", note: "n" }]);
    expect(JSON.stringify(spoolState(a.id))).toContain('"n"');
  });

  it("spool_update", async () => {
    const { a } = await pair((code) => ["spool_update", { spool_code: code, location: "Shelf Q" }]);
    expect(JSON.stringify(spoolState(a.id))).toContain("Shelf Q");
  });

  it("spool_dry_batch", async () => {
    const { a } = await pair((code) => ["spool_dry_batch", { spool_codes: [code], dry_temp_c: 50, dry_hours: 4, at: "2026-06-01" }]);
    expect(JSON.stringify(spoolState(a.id))).toContain("dry");
  });

  it("profile_update: the same fields change, the same answer", async () => {
    const [a, b] = [newSpool(), newSpool()];
    const m = await viaMcp("profile_update", { profile_id: a.pid, manufacturer: "Maker X" });
    const r = await viaRest("profile_update", { profile_id: b.pid, manufacturer: "Maker X" });
    expect(m.ok, m.text).toBe(true);
    expect(r.status, r.text).toBe(200);
    expect(norm(r.text, "-")).toEqual(norm(m.text, "-"));
    expect(profileState(b.pid)).toEqual(profileState(a.pid));
    expect(JSON.stringify(profileState(a.pid))).toContain("Maker X");
  });

  it("spool_event_apply: a previewed delete is carried out the same way, with the fingerprint of its own channel's preview", async () => {
    const make = () => {
      const s = newSpool({ initialWeightG: 1000 });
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
      const last = getSqlite().prepare("SELECT id FROM spool_events WHERE spool_id = ? ORDER BY at DESC, id DESC LIMIT 1").get(s.id) as {
        id: number;
      };
      return { ...s, eventId: last.id };
    };
    const [a, b] = [make(), make()];
    const pa = JSON.parse((await viaMcp("spool_event_preview", { spool_code: a.code, change: "delete", event_id: a.eventId })).text) as {
      fingerprint: string;
    };
    const pb = JSON.parse((await viaRest("spool_event_preview", { spool_code: b.code, change: "delete", event_id: b.eventId })).text) as {
      fingerprint: string;
    };
    // the fingerprint belongs to the plan of ITS spool, so the two differ; each channel applies with its own
    expect(pb.fingerprint).not.toBe("");
    const m = await viaMcp("spool_event_apply", { spool_code: a.code, change: "delete", event_id: a.eventId, fingerprint: pa.fingerprint });
    const r = await viaRest("spool_event_apply", {
      spool_code: b.code,
      change: "delete",
      event_id: b.eventId,
      fingerprint: pb.fingerprint,
    });
    expect(m.ok, m.text).toBe(true);
    expect(r.status, r.text).toBe(200);
    expect(norm(r.text, b.code)).toEqual(norm(m.text, a.code));
    expect(spoolState(b.id)).toEqual(spoolState(a.id));
    expect(spoolState(a.id).events).toHaveLength(1);
  });
});
