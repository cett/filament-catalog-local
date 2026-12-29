import fs from "node:fs";
import path from "node:path";
import { eq, gt } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { createApiToken } from "@/server/api-tokens/store";
import { CAPABILITIES } from "@/server/capabilities";
import { EXPOSED_WRITE_TOOLS, NOT_EXPOSED_TOOLS, exposedTools, handleMcpMessage, type McpContext } from "@/server/mcp/protocol";
import { getEquipment } from "@/server/equipment";
import { getCatalogAddress, getCatalogEnabled, getLowStockG } from "@/server/app-settings";
import { addSpoolEvent } from "@/server/stock";
import { getSystemCurrency } from "@/server/system-currency";
import { dump } from "./capabilities-read-helpers";
import { newProfile, newSpool } from "./capabilities-helpers";

// The writers that joined the exposed list after the first seven (the other tests of the list pin those seven). Everything here goes
// through the MCP protocol with a token, the way an agent calls: each writer works and is logged as mcp with the token's name, takes no
// unknown field, keeps the write rule (a field that is not in the call never changes, null empties, a blank is refused), the ones with a
// client_ref write once, and the plans the purchase and the print recalculation show carry no database id of a spool.

const token = createApiToken("agent-a");
const ctx: McpContext = { source: "mcp", actor: "agent-a", tokenId: token.id, tools: exposedTools() };
let rpcId = 0;
const call = async (name: string, args: unknown = {}) => {
  const r = await handleMcpMessage(
    { jsonrpc: "2.0", id: ++rpcId, method: "tools/call", params: { name: `filament_${name}`, arguments: args } },
    ctx,
  );
  if (!r || !("result" in r)) throw new Error(`${name}: expected a result`);
  const res = r.result as { content: { text: string }[]; isError: boolean };
  return { isError: res.isError, body: JSON.parse(res.content[0]!.text) as Record<string, unknown> };
};
/** The answer of a call that must succeed. */
const ok = async (name: string, args: unknown = {}) => {
  const r = await call(name, args);
  expect(r.isError, `${name}: ${JSON.stringify(r.body)}`).toBe(false);
  return r.body;
};
const codeOf = (r: Awaited<ReturnType<typeof call>>) => (r.body.error as { code: string }).code;

const lastAuditId = () =>
  getDb()
    .select()
    .from(schema.auditEvents)
    .all()
    .reduce((m, r) => Math.max(m, r.id), 0);
const auditSince = (id: number) => getDb().select().from(schema.auditEvents).where(gt(schema.auditEvents.id, id)).all();

/** A purchase of two sealed spools of one profile, through the registry. */
async function purchaseOfTwo(profileId = newProfile()) {
  const { execute, getCapability } = await import("@/server/capabilities");
  const r = await execute(
    getCapability("purchase_create")!,
    {
      purchased_at: "2026-05-01",
      seller: "Shop A",
      items: [{ profile_id: profileId, quantity: 2, unit_price: 20 }],
    },
    { source: "mcp", actor: "agent-a", tokenId: token.id },
  );
  if (!r.ok) throw new Error(`setup: ${JSON.stringify(r.error)}`);
  const v = r.value as { purchaseId: number; spoolCodes: string[] };
  // the line id is internal and not in the answer: the setup reads it from the table
  const item = getDb().select().from(schema.purchaseItems).where(eq(schema.purchaseItems.purchaseId, v.purchaseId)).get()!;
  return { profileId, purchaseId: v.purchaseId, itemId: item.id, codes: v.spoolCodes };
}

/** The replacement of a purchase as the preview and the apply take it: every header field, the complete item list. */
const replaceOf = (purchaseId: number, items: Record<string, unknown>[]) => ({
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
  items,
});
const itemOf = (id: number, profileId: number, quantity: number) => ({
  id,
  profile_id: profileId,
  variant: null,
  quantity,
  unit_price: 20,
  shipping_share: null,
  discount_share: null,
});

const noEv = {
  type: "note",
  at: "",
  remainingG: null,
  usedG: null,
  isEstimate: false,
  dryTempC: null,
  dryHours: null,
  newStatus: null,
  note: null,
  printNote: null,
  printFailed: false,
};

/** A print of 100 g on a bought spool, whose price then rises: the recalculation has one line to change. */
async function pricedPrint() {
  const { profileId, purchaseId, itemId, codes } = await purchaseOfTwo();
  const spool = getDb().select().from(schema.spools).where(eq(schema.spools.code, codes[0]!)).get()!;
  addSpoolEvent(spool.id, { ...noEv, type: "print_use", at: "2026-08-02", usedG: 100, note: "Bracket", printFailed: false } as never);
  getDb().update(schema.purchaseItems).set({ unitPrice: 30 }).where(eq(schema.purchaseItems.id, itemId)).run();
  const printId = getDb().select().from(schema.spoolEvents).where(eq(schema.spoolEvents.spoolId, spool.id)).get()!.printId!;
  return { printId, profileId, purchaseId, code: codes[0]! };
}

const PDF_B64 = Buffer.from("%PDF-1.4\n% neutral fixture\n%%EOF\n").toString("base64");
const PRINTER = {
  name: "Printer A",
  max_nozzle_c: 300,
  max_bed_c: 100,
  enclosed: true,
  heated_chamber: false,
  max_chamber_c: null,
  heated_toolheads: 1,
  hardened_nozzle: false,
  build_volume: "220 x 220 x 250",
};
const DRYER = { name: "Dryer A", min_c: 45, max_c: 70, zones: 1, capacity_spools: 2, power_w: 120 };
let seq = 0;
/** A catalogue entry the app does not have yet: the same id twice is refused, so every call takes a new one. */
const catalogEntry = () => ({
  catalog_id: `vendor:prime:black-${++seq}`,
  catalog_title: "Catalogue: Vendor, Prime",
  catalog_retrieved_at: "2026-12-01T10:00:00Z",
});

/** One valid call per newly exposed writer; a factory sets up what the call needs and returns its arguments. */
const FIRST_SEVEN = [
  "print_add",
  "print_update",
  "spool_event_add",
  "spool_event_apply",
  "profile_update",
  "spool_update",
  "spool_dry_batch",
];
const CALLS: Record<string, () => Promise<unknown>> = {
  print_set_project: async () => ({ print_ids: [(await pricedPrint()).printId], project: "Project A" }),
  spool_add: async () => ({ profile_id: newProfile() }),
  purchase_create: async () => ({
    purchased_at: "2026-05-01",
    seller: "Shop A",
    items: [{ profile_id: newProfile(), quantity: 2, unit_price: 20 }],
  }),
  profile_create: async () => ({ manufacturer: "Maker A", product_name: "Prime", material_family: "PLA" }),
  profile_create_from_catalog: async () => ({
    manufacturer: "Maker B",
    product_name: "Prime",
    material_family: "PLA",
    sku: `CT-${++seq}`,
    ...catalogEntry(),
  }),
  profile_note_add: async () => ({ profile_id: newProfile(), body: "dries well" }),
  profile_source_add: async () => ({ profile_id: newProfile(), title: "Seller page", source_type: "seller" }),
  profile_print_profile_add: async () => ({ profile_id: newProfile(), name: "0.2 draft" }),
  profile_print_profile_update: async () => {
    const profile_id = newProfile();
    const added = (await ok("profile_print_profile_add", { profile_id, name: "0.2 draft" })) as { id: number };
    return { profile_id, print_profile_id: added.id, name: "0.2 final" };
  },
  purchase_update_apply: async () => {
    const p = await purchaseOfTwo();
    const body = replaceOf(p.purchaseId, [itemOf(p.itemId, p.profileId, 1)]);
    const plan = (await ok("purchase_update_preview", body)) as { fingerprint: string };
    // the plan deletes the second spool, so the call needs the explicit yes (the refusal is tested below)
    return { ...body, fingerprint: plan.fingerprint, confirm_removal: true };
  },
  print_cost_recalc_apply: async () => {
    const p = await pricedPrint();
    const plan = (await ok("print_cost_recalc_preview", { print_id: p.printId })) as { fingerprint: string };
    return { print_id: p.printId, fingerprint: plan.fingerprint };
  },
  equipment_printer_save: async () => PRINTER,
  equipment_dryer_save: async () => DRYER,
  equipment_dryer_add: async () => ({ name: `Dryer ${++seq}`, max_c: 80 }),
  equipment_dryer_update: async () => ({
    dryer_id: ((await ok("equipment_dryer_add", { name: `Dryer ${++seq}` })) as { id: number }).id,
    max_c: 85,
  }),
  equipment_drying_thresholds_save: async () => ({ low: 25, medium: 35, high: 45, very_high: 55 }),
  settings_low_stock_save: async () => ({ low_stock_g: 650 }),
  // the currency in force: it cannot change once a purchase exists, and this file buys things
  settings_system_currency_save: async () => ({ system_currency: getSystemCurrency() }),
  settings_advanced_save: async () => ({ cache_ttl_hours: 6, fit_reserve_c: 4, fit_hard_ease: 2, upload_max_mib: 7 }),
  // a host the app answers to: an agent may not save another one (tests/labels.test.ts)
  settings_label_base_url_save: async () => ({ label_base_url: "http://localhost:3210" }),
  document_upload: async () => ({ profile_id: newProfile(), kind: "tds", file_name: "datasheet.pdf", content_base64: PDF_B64 }),
  demo_load: async () => ({}),
  // one copy in the data folder of the test; the interval, the rotation and the failures are in tests/backup.test.ts
  backup_create: async () => ({}),
  location_save: async () => ({ name: `Place ${++seq}`, kind: "shelf" }),
  location_move: async () => {
    const place = async (name: string) =>
      ((await ok("location_save", { name, kind: "other" })) as { location: { id: number } }).location.id;
    return { location_id: await place(`Moved ${++seq}`), parent_id: await place(`Target ${++seq}`) };
  },
  spool_move: async () => {
    const slot = (await ok("location_save", { name: `Slot ${++seq}`, kind: "slot" })) as { location: { id: number } };
    return { moves: [{ spool_code: newSpool().code, to_location_id: slot.location.id }] };
  },
  location_convert_apply: async () => {
    const text = `Attic ${++seq}`;
    await ok("spool_update", { spool_code: newSpool().code, location: text });
    const choice = { items: [{ text, action: "new_root" }] };
    const shown = (await ok("location_convert_preview", choice)) as { fingerprint: string };
    return { ...choice, fingerprint: shown.fingerprint };
  },
  location_bag_create: async () => ({ spool_codes: [newSpool().code], name: `Bag ${++seq}` }),
};

describe("the writers of this list", () => {
  it("together with the first seven they are the exposed list, no more and no fewer", () => {
    expect([...FIRST_SEVEN, ...Object.keys(CALLS)].sort()).toEqual([...EXPOSED_WRITE_TOOLS].sort());
  });

  // the system currency is set first, before any purchase exists in another one
  it.each(Object.keys(CALLS))("%s works over the protocol, and every row it leaves is labelled mcp with the token's name", async (name) => {
    const args = await CALLS[name]!();
    const mark = lastAuditId();
    const r = await call(name, args);
    expect(r.isError, `${name}: ${JSON.stringify(r.body)}`).toBe(false);
    const rows = auditSince(mark);
    expect(rows.length, `${name} left no row`).toBeGreaterThanOrEqual(1);
    for (const row of rows) expect(row, name).toMatchObject({ source: "mcp", actor: "agent-a" });
  });

  it.each(Object.keys(CALLS))("%s refuses an unknown field and writes nothing", async (name) => {
    const args = (await CALLS[name]!()) as Record<string, unknown>;
    const before = dump();
    const r = await call(name, { ...args, no_such_field: 1 });
    expect(r.isError).toBe(true);
    expect(codeOf(r)).toBe("invalid_input");
    expect(dump()).toBe(before);
  });
});

describe("a repeated client_ref writes once", () => {
  const WITH_REF = [
    "spool_add",
    "purchase_create",
    "profile_create",
    "profile_create_from_catalog",
    "profile_note_add",
    "profile_source_add",
    "profile_print_profile_add",
    "location_save",
    "equipment_dryer_add",
    "spool_move",
    "location_bag_create",
  ];

  it("the writers with a reference are exactly these", () => {
    expect(
      exposedTools()
        .filter((c) => c.kind === "write" && c.clientRef === true && !FIRST_SEVEN.includes(c.name))
        .map((c) => c.name)
        .sort(),
    ).toEqual([...WITH_REF].sort());
  });

  it.each(WITH_REF)(
    "%s: the second call answers like the first and changes nothing, another input is client_ref_conflict",
    async (name) => {
      const args = (await CALLS[name]!()) as Record<string, unknown>;
      const first = await call(name, { ...args, client_ref: `ref-${name}` });
      expect(first.isError).toBe(false);
      const afterFirst = dump();
      const again = await call(name, { ...args, client_ref: `ref-${name}` });
      expect(again).toEqual(first);
      expect(dump()).toBe(afterFirst);
      // a different input under the same reference is a conflict, and nothing is written
      const other = name === "spool_add" ? { profile_id: newProfile() } : { ...args, profile_id: newProfile() };
      const changed =
        name === "profile_create" || name === "profile_create_from_catalog"
          ? { ...args, product_name: "Other" }
          : name === "purchase_create"
            ? { ...args, seller: "Shop B" }
            : name === "location_save"
              ? { ...args, name: "Other place" }
              : name === "equipment_dryer_add"
                ? { ...args, name: "Other dryer" }
                : name === "spool_move"
                  ? { ...args, mark_opened: false }
                  : name === "location_bag_create"
                    ? { ...args, name: "Other bag" }
                    : other;
      const before = dump();
      const conflict = await call(name, { ...changed, client_ref: `ref-${name}` });
      expect(conflict.isError).toBe(true);
      expect(codeOf(conflict)).toBe("client_ref_conflict");
      expect(dump()).toBe(before);
    },
  );
});

describe("purchase_create with a client_ref", () => {
  const form = () => ({
    purchased_at: "2026-05-01",
    seller: "Shop A",
    items: [
      { profile_id: newProfile(), quantity: 2, unit_price: 20 },
      { profile_id: newProfile(), quantity: 3, unit_price: 25 },
    ],
  });
  const count = (t: typeof schema.purchases | typeof schema.spools | typeof schema.purchaseItems) => getDb().select().from(t).all().length;
  /** A key that names a database id: the id of a line, or of a spool (a coded object with an id key). */
  const idKeys = (v: unknown, path = "$"): string[] => {
    if (Array.isArray(v)) return v.flatMap((x, i) => idKeys(x, `${path}[${i}]`));
    if (v === null || typeof v !== "object") return [];
    return Object.entries(v).flatMap(([k, x]) =>
      /^(spoolIds?|spool_ids?|purchaseItemIds?|itemIds?|id)$/.test(k) ? [`${path}.${k}`] : idKeys(x, `${path}.${k}`),
    );
  };

  it("a repeat is one purchase and the sum of the quantities in spools; the answer and the stored result carry codes, no id", async () => {
    const args = { ...form(), client_ref: "ref-purchase-once" };
    const [p0, s0, i0] = [count(schema.purchases), count(schema.spools), count(schema.purchaseItems)];
    const first = await call("purchase_create", args);
    expect(first.isError).toBe(false);
    const again = await call("purchase_create", args);
    expect(again).toEqual(first);
    expect([count(schema.purchases) - p0, count(schema.spools) - s0, count(schema.purchaseItems) - i0]).toEqual([1, 5, 2]);

    const body = first.body as { purchaseId: number; spoolCodes: string[] };
    expect(Object.keys(body).sort()).toEqual(["purchaseId", "spoolCodes"]);
    expect(body.spoolCodes).toHaveLength(5);
    expect(body.spoolCodes.every((c) => /^FC-\d{4}$/.test(c))).toBe(true);
    expect(idKeys(body)).toEqual([]);

    // what the store keeps for a replay is the same value, so the internal ids are not kept there either
    const stored = getDb().select().from(schema.apiClientRefs).where(eq(schema.apiClientRefs.clientRef, "ref-purchase-once")).get()!;
    expect(JSON.parse(stored.resultJson)).toEqual(body);
    expect(idKeys(JSON.parse(stored.resultJson))).toEqual([]);
  });

  it("the same reference with another input is client_ref_conflict and writes nothing", async () => {
    const args = { ...form(), client_ref: "ref-purchase-conflict" };
    await ok("purchase_create", args);
    const before = dump();
    const r = await call("purchase_create", { ...args, seller: "Shop B" });
    expect(r.isError).toBe(true);
    expect(codeOf(r)).toBe("client_ref_conflict");
    expect(dump()).toBe(before);
  });

  it("without a reference two identical calls are two purchases (the reference is what makes a repeat safe)", async () => {
    const args = form();
    const p0 = count(schema.purchases);
    await ok("purchase_create", args);
    await ok("purchase_create", args);
    expect(count(schema.purchases) - p0).toBe(2);
  });
});

describe("the write rule: a field that is not in the call never changes", () => {
  it("equipment_printer_save and equipment_dryer_save keep what is not named, null empties, a blank text is refused", async () => {
    await ok("equipment_printer_save", PRINTER);
    await ok("equipment_printer_save", { name: "Printer B" });
    expect(getEquipment().printer).toMatchObject({ name: "Printer B", maxNozzleC: 300, maxBedC: 100, enclosed: true });
    await ok("equipment_printer_save", { max_bed_c: null });
    expect(getEquipment().printer).toMatchObject({ name: "Printer B", maxNozzleC: 300, maxBedC: null });
    const before = dump();
    const blank = await call("equipment_printer_save", { name: "  " });
    expect(codeOf(blank)).toBe("invalid_input");
    expect(dump()).toBe(before);

    await ok("equipment_dryer_save", DRYER);
    await ok("equipment_dryer_save", { power_w: 150 });
    expect(getEquipment().dryer).toMatchObject({ name: "Dryer A", minC: 45, maxC: 70, powerW: 150 });
  });

  it("the settings writers need every field, and a refused value stores nothing", async () => {
    await ok("settings_low_stock_save", { low_stock_g: 600 });
    expect(getLowStockG()).toBe(600);
    const before = dump();
    expect(codeOf(await call("settings_low_stock_save", {}))).toBe("invalid_input");
    expect(codeOf(await call("settings_low_stock_save", { low_stock_g: " " }))).toBe("invalid_input");
    expect(codeOf(await call("settings_system_currency_save", {}))).toBe("invalid_input");
    expect(codeOf(await call("settings_advanced_save", { cache_ttl_hours: 6, fit_reserve_c: 4, fit_hard_ease: 2 }))).toBe("invalid_input");
    expect(codeOf(await call("equipment_drying_thresholds_save", { low: 25, medium: 35, high: 45 }))).toBe("invalid_input");
    expect(dump()).toBe(before);
    expect(getLowStockG()).toBe(600);
  });

  it("profile_print_profile_update changes the named fields and merges the settings key by key", async () => {
    const profile_id = newProfile();
    const added = (await ok("profile_print_profile_add", {
      profile_id,
      name: "Draft",
      slicer: "Slicer A",
      printer: "Printer A",
      settings: [
        { key: "layer_height", value: 0.2 },
        { key: "speed", value: 60 },
      ],
    })) as { id: number };
    await ok("profile_print_profile_update", {
      profile_id,
      print_profile_id: added.id,
      printer: null,
      settings: [
        { key: "speed", value: 80 },
        { key: "layer_height", value: null },
      ],
    });
    const row = getDb().select().from(schema.printProfiles).where(eq(schema.printProfiles.id, added.id)).get()!;
    expect(row).toMatchObject({ name: "Draft", slicer: "Slicer A", printer: null });
    expect(JSON.stringify(row)).toContain("80");
    expect(JSON.stringify(row)).not.toContain("layer_height");
  });
});

describe("settings_catalog_save stays on the interface: an agent cannot aim the server's network reach", () => {
  it("is in the registry, on the named not-exposed list with a reason, and not exposed", () => {
    expect(CAPABILITIES.some((c) => c.name === "settings_catalog_save")).toBe(true);
    expect(Object.keys(NOT_EXPOSED_TOOLS)).toEqual(["settings_catalog_save"]);
    expect(NOT_EXPOSED_TOOLS.settings_catalog_save).toMatch(/SERVER makes/);
    expect(EXPOSED_WRITE_TOOLS).not.toContain("settings_catalog_save");
    expect(exposedTools().map((c) => c.name)).not.toContain("settings_catalog_save");
  });

  it("is not listed, and a call answers like a name that does not exist, with the address and the switch untouched", async () => {
    const list = (await handleMcpMessage({ jsonrpc: "2.0", id: 9001, method: "tools/list" }, ctx)) as {
      result: { tools: { name: string }[] };
    };
    expect(list.result.tools.map((t) => t.name)).not.toContain("filament_settings_catalog_save");
    const address = getCatalogAddress();
    const enabled = getCatalogEnabled();
    const r = await handleMcpMessage(
      {
        jsonrpc: "2.0",
        id: 9002,
        method: "tools/call",
        params: {
          name: "filament_settings_catalog_save",
          arguments: { catalog_address: "https://catalog.example.org/a.json", catalog_enabled: true },
        },
      },
      ctx,
    );
    expect(r).toMatchObject({ error: { code: -32602, message: "Unknown tool." } });
    expect(getCatalogAddress()).toBe(address);
    expect(getCatalogEnabled()).toBe(enabled);
  });
});

describe("the plans an agent sees carry no database id of a spool", () => {
  const keysDeep = (v: unknown, out: string[] = []): string[] => {
    if (Array.isArray(v)) v.forEach((x) => keysDeep(x, out));
    else if (v && typeof v === "object")
      for (const [k, x] of Object.entries(v)) {
        out.push(k);
        keysDeep(x, out);
      }
    return out;
  };

  it("a lowered quantity lists the spool that goes by its code and its line, in the preview and in the apply, and the fingerprint still works", async () => {
    const p = await purchaseOfTwo();
    const body = replaceOf(p.purchaseId, [itemOf(p.itemId, p.profileId, 1)]);
    const preview = (await ok("purchase_update_preview", body)) as {
      fingerprint: string;
      spoolsToDelete: Record<string, unknown>[];
    };
    expect(preview.spoolsToDelete).toHaveLength(1);
    // the newest untouched spool goes first
    expect(preview.spoolsToDelete[0]).toEqual({ code: p.codes[1], itemId: p.itemId });
    expect(keysDeep(preview)).not.toContain("spoolId");
    const applied = (await ok("purchase_update_apply", { ...body, fingerprint: preview.fingerprint, confirm_removal: true })) as {
      spoolsToDelete: Record<string, unknown>[];
    };
    expect(applied.spoolsToDelete).toEqual([{ code: p.codes[1], itemId: p.itemId }]);
    expect(await ok("spool_list", {})).toBeTruthy();
    const left = getDb().select().from(schema.spools).where(eq(schema.spools.purchaseItemId, p.itemId)).all();
    expect(left.map((s) => s.code)).toEqual([p.codes[0]]);
  });

  it("a changed product lists the spools that move by their code, without an id", async () => {
    const p = await purchaseOfTwo();
    const other = newProfile();
    const body = replaceOf(p.purchaseId, [itemOf(p.itemId, other, 2)]);
    const preview = (await ok("purchase_update_preview", body)) as { spoolsToMove: Record<string, unknown>[] };
    expect(preview.spoolsToMove.map((m) => m.code).sort()).toEqual([...p.codes].sort());
    for (const m of preview.spoolsToMove) {
      expect(Object.keys(m)).not.toContain("id");
      expect(m).toMatchObject({ fromProfileId: p.profileId, toProfileId: other });
    }
  });

  it("a repeated purchase_update_apply is refused: its preview is out of date by then", async () => {
    const p = await purchaseOfTwo();
    const body = replaceOf(p.purchaseId, [itemOf(p.itemId, p.profileId, 1)]);
    const preview = (await ok("purchase_update_preview", body)) as { fingerprint: string };
    await ok("purchase_update_apply", { ...body, fingerprint: preview.fingerprint, confirm_removal: true });
    const before = dump();
    const again = await call("purchase_update_apply", { ...body, fingerprint: preview.fingerprint, confirm_removal: true });
    expect(again.isError).toBe(true);
    expect(dump()).toBe(before);
  });

  describe("purchase_update_apply deletes spools only with confirm_removal", () => {
    const setup = async () => {
      const p = await purchaseOfTwo();
      const body = replaceOf(p.purchaseId, [itemOf(p.itemId, p.profileId, 1)]);
      const preview = (await ok("purchase_update_preview", body)) as { fingerprint: string };
      return { p, body, fingerprint: preview.fingerprint };
    };

    it.each([
      ["missing", undefined],
      ["false", false],
    ] as const)("confirm_removal %s: confirm_required with the codes and the count, no write and no audit row", async (_label, value) => {
      const { p, body, fingerprint } = await setup();
      const before = dump();
      const mark = lastAuditId();
      const r = await call("purchase_update_apply", { ...body, fingerprint, ...(value === undefined ? {} : { confirm_removal: value }) });
      expect(r.isError).toBe(true);
      expect(codeOf(r)).toBe("confirm_required");
      const message = (r.body.error as { message: string }).message;
      // the code of the spool that would go (the newest untouched one) and the count; never a database id
      expect(message).toContain(p.codes[1]);
      expect(message).not.toContain(p.codes[0]);
      expect(message).toContain("delete 1 spools");
      expect(message).toContain("confirm_removal: true");
      expect(dump()).toBe(before);
      expect(auditSince(mark)).toEqual([]);
    });

    it("confirm_removal: true carries it out and the log names the surface and the token", async () => {
      const { p, body, fingerprint } = await setup();
      const mark = lastAuditId();
      await ok("purchase_update_apply", { ...body, fingerprint, confirm_removal: true });
      const left = getDb().select().from(schema.spools).where(eq(schema.spools.purchaseItemId, p.itemId)).all();
      expect(left.map((s) => s.code)).toEqual([p.codes[0]]);
      const rows = auditSince(mark);
      expect(rows.length).toBeGreaterThanOrEqual(1);
      for (const row of rows) expect(row).toMatchObject({ source: "mcp", actor: "agent-a" });
      expect(rows.some((row) => row.entity === "spool" && row.action === "delete")).toBe(true);
    });

    it("an update that deletes nothing needs no confirmation, and the field changes nothing there", async () => {
      const p = await purchaseOfTwo();
      const body = { ...replaceOf(p.purchaseId, [itemOf(p.itemId, p.profileId, 2)]), seller: "Shop B" };
      const preview = (await ok("purchase_update_preview", body)) as { fingerprint: string; spoolsToDelete: unknown[] };
      expect(preview.spoolsToDelete).toEqual([]);
      await ok("purchase_update_apply", { ...body, fingerprint: preview.fingerprint });
      expect(getDb().select().from(schema.purchases).where(eq(schema.purchases.id, p.purchaseId)).get()?.seller).toBe("Shop B");
    });

    it("the fingerprint is checked BEFORE the confirmation: a stale plan answers preview_stale, not confirm_required", async () => {
      const { p, body } = await setup();
      const r = await call("purchase_update_apply", { ...body, fingerprint: "0".repeat(64) });
      expect(r.isError).toBe(true);
      expect(codeOf(r)).toBe("preview_stale");
      // the plan really deletes: with the right fingerprint the same call asks for the confirmation
      const preview = (await ok("purchase_update_preview", body)) as { fingerprint: string };
      expect(codeOf(await call("purchase_update_apply", { ...body, fingerprint: preview.fingerprint }))).toBe("confirm_required");
      expect(p.codes).toHaveLength(2);
    });

    it("names ten codes and counts the rest when many spools would go", async () => {
      const p = await purchaseOfTwo();
      const many = await (async () => {
        const { execute, getCapability } = await import("@/server/capabilities");
        const r = await execute(
          getCapability("purchase_create")!,
          { purchased_at: "2026-05-01", seller: "Shop A", items: [{ profile_id: p.profileId, quantity: 13, unit_price: 20 }] },
          { source: "mcp", actor: "agent-a", tokenId: token.id },
        );
        if (!r.ok) throw new Error("setup");
        const id = (r.value as { purchaseId: number }).purchaseId;
        return { id, itemId: getDb().select().from(schema.purchaseItems).where(eq(schema.purchaseItems.purchaseId, id)).get()!.id };
      })();
      const body = replaceOf(many.id, [itemOf(many.itemId, p.profileId, 1)]);
      const preview = (await ok("purchase_update_preview", body)) as { fingerprint: string };
      const r = await call("purchase_update_apply", { ...body, fingerprint: preview.fingerprint });
      const message = (r.body.error as { message: string }).message;
      expect(message).toContain("delete 12 spools");
      expect(message).toContain("and 2 more");
      expect(message.match(/FC-\d+/g)).toHaveLength(10);
    });
  });

  it("the cost recalculation names each line's spool by its code, the apply stores the cost once, and a repeat is refused", async () => {
    const p = await pricedPrint();
    const preview = (await ok("print_cost_recalc_preview", { print_id: p.printId })) as {
      fingerprint: string;
      changes: number;
      lines: Record<string, unknown>[];
    };
    expect(preview.changes).toBe(1);
    expect(preview.lines.map((l) => l.spoolCode)).toEqual([p.code]);
    expect(keysDeep(preview)).not.toContain("spoolId");
    const applied = (await ok("print_cost_recalc_apply", { print_id: p.printId, fingerprint: preview.fingerprint })) as {
      lines: Record<string, unknown>[];
    };
    expect(applied.lines.map((l) => l.spoolCode)).toEqual([p.code]);
    expect(keysDeep(applied)).not.toContain("spoolId");
    const before = dump();
    const again = await call("print_cost_recalc_apply", { print_id: p.printId, fingerprint: preview.fingerprint });
    expect(again.isError).toBe(true);
    expect(codeOf(again)).toBe("preview_stale");
    expect(dump()).toBe(before);
  });

  it("spool_add answers with the state of the spool, which names it by its code", async () => {
    const profile_id = newProfile();
    const body = await ok("spool_add", { profile_id, location: "Shelf A" });
    expect(body).toMatchObject({ status: "sealed", location: "Shelf A" });
    expect(String(body.code)).toMatch(/^FC-\d{4}$/);
    expect(Object.keys(body)).not.toContain("id");
    const s = newSpool();
    expect(s.code).not.toBe(body.code);
  });
});

describe("what the docs say about repeating", () => {
  it("document_upload says it is not idempotent and takes no client_ref, in its description and in the docs of both languages", async () => {
    const cap = exposedTools().find((c) => c.name === "document_upload")!;
    expect(cap.clientRef).not.toBe(true);
    expect(cap.annotations.idempotentHint).toBe(false);
    expect(cap.description).toMatch(/Not idempotent/);
    expect(cap.description).toMatch(/stores the document again/);
    expect(cap.description).toMatch(/profile_get/);
    // the reader it names really lists the documents of a profile
    expect(CAPABILITIES.find((c) => c.name === "profile_get")?.description).toMatch(/documents/);
    const root = path.resolve(import.meta.dirname, "..");
    expect(fs.readFileSync(path.join(root, "docs/en/3-operations.md"), "utf8")).toMatch(
      /repeated `document_upload` stores the document again/,
    );
    expect(fs.readFileSync(path.join(root, "docs/hu/3-operations.md"), "utf8")).toMatch(
      /ismételt `document_upload` viszont újra eltárolja/,
    );
  });

  it("a repeated demo_load loads nothing more, a repeated document_upload stores the document again", async () => {
    await ok("demo_load", {});
    const rows = () =>
      [schema.materialProfiles, schema.spools, schema.purchases, schema.documents].map((t) => getDb().select().from(t).all().length);
    const before = rows();
    // nothing is loaded the second time (the answer is null); the call itself is still logged, as every write is
    expect(await ok("demo_load", {})).toBeNull();
    expect(rows()).toEqual(before);

    const profile_id = newProfile();
    const args = { profile_id, kind: "tds", file_name: "datasheet.pdf", content_base64: PDF_B64 };
    await ok("document_upload", args);
    await ok("document_upload", args);
    expect(getDb().select().from(schema.documents).where(eq(schema.documents.profileId, profile_id)).all()).toHaveLength(2);
  });
});
