import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { describe, expect, it } from "vitest";
import { CAPABILITIES, SCHEMA_VERSION, describeCapabilities, getCapability } from "@/server/capabilities";
import { inputJsonSchema } from "@/server/capabilities/describe";
import { isPlainDescription, toInputJsonSchema } from "@/server/capabilities/json-schema";
import { CAPABILITY_NAME, defineCapability, type Capability } from "@/server/capabilities/types";
import { ERROR_CODES } from "@/server/error-codes";

// The registry itself: the shape of every entry, the machine description pinned to a golden file, and the guard that no server
// action is left without a capability.

const ROOT = path.resolve(__dirname, "..");

const noop = () => undefined;
const base = { description: "d", actions: [], run: noop } as const;

describe("defineCapability refuses a wrong entry at load time", () => {
  it("a name that is not snake_case", () => {
    for (const name of ["Spool_add", "spool-add", "_x", "x_", "x__y", "1x", "", "spool add"]) {
      expect(() => defineCapability({ ...base, name, kind: "write", input: z.object({}) })).toThrow(/snake_case/);
    }
    expect(CAPABILITY_NAME.test("spool_event_add")).toBe(true);
  });

  it("a destructive entry with no text to say what it removes", () => {
    expect(() => defineCapability({ ...base, name: "x_delete", kind: "destructive", input: z.object({}) })).toThrow(/confirmText/);
  });

  it("a read entry that takes a client_ref (a read has nothing to repeat)", () => {
    expect(() => defineCapability({ ...base, name: "x_list", kind: "read", clientRef: true, input: z.object({}) })).toThrow(/client_ref/);
  });
});

describe("every registry entry", () => {
  it("has a unique snake_case name and an English description", () => {
    const names = CAPABILITIES.map((c) => c.name);
    expect(new Set(names).size).toBe(names.length);
    for (const c of CAPABILITIES) {
      expect(CAPABILITY_NAME.test(c.name)).toBe(true);
      expect(c.description.length).toBeGreaterThan(20);
      // no accented letter: the description is the English text an agent reads
      expect(c.description).toMatch(/^[\x20-\x7e]+$/);
    }
  });

  it("derives its method and annotations from its kind (a read is a GET and read-only, a destructive one is flagged)", () => {
    for (const c of CAPABILITIES) {
      expect(c.method).toBe(c.kind === "read" ? "GET" : "POST");
      expect(c.annotations.readOnlyHint).toBe(c.kind === "read");
      expect(c.annotations.destructiveHint).toBe(c.kind === "destructive");
      expect(c.annotations.openWorldHint).toBe(false);
    }
  });

  it("a destructive entry takes the optional confirm flag, and no other entry does", () => {
    for (const c of CAPABILITIES) {
      const props = (inputJsonSchema(c).properties ?? {}) as Record<string, unknown>;
      expect("confirm" in props).toBe(c.kind === "destructive");
      expect((inputJsonSchema(c).required as string[] | undefined) ?? []).not.toContain("confirm");
    }
  });

  it("refuses an unknown field at every level: every object in an input schema is closed", () => {
    const closed = (schema: unknown): boolean => {
      if (Array.isArray(schema)) return schema.every(closed);
      if (schema === null || typeof schema !== "object") return true;
      const s = schema as Record<string, unknown>;
      if (s.type === "object" && s.additionalProperties !== false) return false;
      return Object.values(s).every(closed);
    };
    for (const c of CAPABILITIES) expect(closed(inputJsonSchema(c))).toBe(true);
    // the check can fail: a nested open object is caught
    expect(closed({ type: "object", additionalProperties: false, properties: { a: { type: "object", properties: {} } } })).toBe(false);
  });

  it("names every spool by its code and never by a bare id field", () => {
    for (const c of CAPABILITIES) {
      const props = Object.keys((inputJsonSchema(c).properties ?? {}) as object);
      expect(props).not.toContain("spool_id");
      expect(props).not.toContain("id");
    }
  });

  it("is found by name, and an unknown name is not", () => {
    expect(getCapability("spool_add")?.name).toBe("spool_add");
    expect(getCapability("spool_nothing")).toBeUndefined();
  });
});

/** A read capability's input is flat: scalars and lists of scalars only, so it can travel as query parameters. */
function isFlat(cap: Pick<Capability, "input">): boolean {
  const props = (z.toJSONSchema(cap.input, { target: "draft-2020-12", io: "input" }).properties ?? {}) as Record<
    string,
    Record<string, unknown>
  >;
  const scalar = (s: Record<string, unknown>): boolean => {
    const variants = (s.anyOf as Record<string, unknown>[] | undefined) ?? [s];
    // a nullable field is `type: ["number", "null"]`
    return variants.every((v) => [v.type].flat().every((ty) => ["string", "number", "integer", "boolean", "null"].includes(ty as string)));
  };
  return Object.values(props).every((s) => {
    if (s.type === "array") return scalar(s.items as Record<string, unknown>);
    return scalar(s);
  });
}

describe("the input of a read capability is flat", () => {
  it("holds for every read entry of the registry", () => {
    const reads = CAPABILITIES.filter((c) => c.kind === "read");
    expect(reads.map((c) => c.name)).toEqual(["spool_event_preview", "print_cost_recalc_preview"]);
    for (const c of reads) expect(isFlat(c)).toBe(true);
  });

  it("the check can fail: a nested object or a list of objects is not flat", () => {
    expect(
      isFlat({ input: z.object({ a: z.string(), b: z.array(z.string()), c: z.enum(["x", "y"]).optional(), d: z.number().nullable() }) }),
    ).toBe(true);
    expect(isFlat({ input: z.object({ a: z.object({ b: z.string() }) }) })).toBe(false);
    expect(isFlat({ input: z.object({ a: z.array(z.object({ b: z.string() })) }) })).toBe(false);
  });

  it("a write entry may take a nested input (print_add has lines)", () => {
    expect(isFlat(getCapability("print_add")!)).toBe(false);
  });
});

describe("the JSON Schema conversion", () => {
  it("every input schema of the registry converts as an input, none is unrepresentable", () => {
    for (const c of CAPABILITIES) {
      const schema = toInputJsonSchema(c.input);
      expect(schema.type).toBe("object");
      expect(schema.additionalProperties).toBe(false);
    }
  });

  it("an input that cannot be represented is refused when the entry is defined, not when it is described", () => {
    const withTransform = z.object({ n: z.string().transform(Number) });
    expect(() => defineCapability({ ...base, name: "x_add", kind: "write", input: withTransform })).not.toThrow();
    const unrepresentable = z.object({ f: z.custom<() => void>((v) => typeof v === "function") });
    expect(() => defineCapability({ ...base, name: "x_fn", kind: "write", input: unrepresentable })).toThrow();
  });

  it("an output schema is a plain description: a transform or a default is refused", () => {
    const ok = z.object({ id: z.number(), code: z.string().nullable() });
    expect(() => defineCapability({ ...base, name: "x_get", kind: "read", input: z.object({}), output: ok })).not.toThrow();
    expect(isPlainDescription(ok)).toBe(true);
    for (const bad of [z.object({ n: z.string().transform(Number) }), z.object({ n: z.number().default(1) })]) {
      expect(() => defineCapability({ ...base, name: "x_get", kind: "read", input: z.object({}), output: bad })).toThrow();
    }
  });

  it("the converter lives in one file: nothing else in src calls toJSONSchema", () => {
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, d.name);
        if (d.isDirectory()) walk(p);
        else if (/\.tsx?$/.test(d.name) && /\.toJSONSchema\(/.test(fs.readFileSync(p, "utf8")))
          hits.push(path.relative(ROOT, p).split(path.sep).join("/"));
      }
    };
    walk(path.join(ROOT, "src"));
    expect(hits).toEqual(["src/server/capabilities/json-schema.ts"]);
  });
});

describe("the machine description", () => {
  const catalog = describeCapabilities(CAPABILITIES, SCHEMA_VERSION);

  it("says its JSON Schemas are advisory: the executor checks every call again", () => {
    expect(catalog.validation).toBe("advisory");
  });

  it("lists the registry entries in order, with the schema version and the error codes", () => {
    expect(catalog.schema_version).toBe("1.0");
    expect(catalog.capabilities.map((c) => c.name)).toEqual(CAPABILITIES.map((c) => c.name));
    expect(catalog.error_codes).toEqual({ ...ERROR_CODES });
  });

  it("carries the JSON schema of each input, with its required fields", () => {
    const update = catalog.capabilities.find((c) => c.name === "spool_delete")!;
    expect(update.input_schema.type).toBe("object");
    expect(update.input_schema.required).toEqual(["spool_code"]);
    const printUpdate = catalog.capabilities.find((c) => c.name === "print_update")!;
    expect(printUpdate.input_schema.required).toEqual(["print_id", "name", "note", "failed"]);
  });

  it("an entry with an output schema lists it, one without lists none", () => {
    const withOutput = defineCapability({ ...base, name: "x_get", kind: "read", input: z.object({}), output: z.object({ n: z.number() }) });
    const [described] = describeCapabilities([withOutput], "1.0").capabilities;
    expect(described.output_schema?.type).toBe("object");
    expect(catalog.capabilities.every((c) => !("output_schema" in c))).toBe(true);
  });

  it("the fingerprint moves with a field, a type, a requirement and a description", () => {
    const fp = (shape: z.ZodRawShape) =>
      describeCapabilities([defineCapability({ ...base, name: "x_add", kind: "write", input: z.object(shape) })], "1.0").capabilities[0]
        .input_fingerprint;
    const a = fp({ n: z.number() });
    expect(fp({ n: z.number() })).toBe(a);
    expect(fp({ n: z.string() })).not.toBe(a);
    expect(fp({ n: z.number().optional() })).not.toBe(a);
    expect(fp({ n: z.number(), m: z.number() })).not.toBe(a);
    expect(fp({ n: z.number().describe("grams") })).not.toBe(a);
  });

  it("is pinned: the names, kinds, methods, fingerprints, error codes and the version change only on purpose", () => {
    const file = path.join(ROOT, "tests/golden/capabilities.json");
    const actual = {
      schema_version: catalog.schema_version,
      validation: catalog.validation,
      capabilities: catalog.capabilities.map((c) => ({
        name: c.name,
        kind: c.kind,
        method: c.method,
        client_ref: c.client_ref,
        input_fingerprint: c.input_fingerprint,
      })),
      error_codes: catalog.error_codes,
    };
    if (process.env.UPDATE_GOLDEN === "1") fs.writeFileSync(file, JSON.stringify(actual, null, 2) + "\n");
    expect(actual).toEqual(JSON.parse(fs.readFileSync(file, "utf8")));
  });
});

// ---- the coverage guard ------------------------------------------------------------------------------------------------

const ACTION_FILES = ["src/app/actions.ts", "src/app/settings-actions.ts", "src/app/equipment-actions.ts"];

/**
 * The actions that have NO capability yet: the entities of the next slice (profile, purchase, document and import, settings,
 * equipment). This list is explicit and exact: the slice that gives an action its capability removes it from here, and the
 * last of them leaves the list empty.
 */
const PENDING_ACTIONS = [
  "addNoteAction",
  "addSourceAction",
  "applyPurchaseUpdateAction",
  "clearDryerAction",
  "clearPrinterAction",
  "createPurchaseAction",
  "deleteDocumentAction",
  "deleteNoteAction",
  "deletePrintProfileAction",
  "deleteProfileAction",
  "deletePurchaseAction",
  "deleteSourceAction",
  "getEquipmentAction",
  "importFileAction",
  "loadDemoAction",
  "previewPurchaseUpdateAction",
  "removeDemoAction",
  "resetDryingThresholdsAction",
  "saveAdvancedSettingsAction",
  "saveCatalogSettingsAction",
  "saveDryerAction",
  "saveDryingThresholdsAction",
  "saveLowStockAction",
  "savePrintProfileAction",
  "savePrinterAction",
  "saveProfileAction",
  "saveSystemCurrencyAction",
  "updateSpoolAction", // PR 4: it brings the spool update as a partial one; the whole-record replace would clash with it on one name
  "uploadAction",
];

const exportedActions = (): string[] =>
  ACTION_FILES.flatMap((f) => [...fs.readFileSync(path.join(ROOT, f), "utf8").matchAll(/^export async function (\w+)/gm)].map((m) => m[1]));

describe("the coverage guard: every server action has a capability or is on the pending list", () => {
  const actions = exportedActions();
  const covered = new Set(CAPABILITIES.flatMap((c) => c.actions));

  it("finds the 38 actions of the three files", () => {
    expect(actions).toHaveLength(38);
    expect(new Set(actions).size).toBe(38);
  });

  it("an action is covered or pending, never both, never neither", () => {
    const neither = actions.filter((a) => !covered.has(a) && !PENDING_ACTIONS.includes(a));
    const both = actions.filter((a) => covered.has(a) && PENDING_ACTIONS.includes(a));
    expect(neither).toEqual([]);
    expect(both).toEqual([]);
  });

  it("every action a capability names exists, and every pending name is a real action (no stale entry)", () => {
    expect([...covered].filter((a) => !actions.includes(a))).toEqual([]);
    expect(PENDING_ACTIONS.filter((a) => !actions.includes(a))).toEqual([]);
    expect(new Set(PENDING_ACTIONS).size).toBe(PENDING_ACTIONS.length);
  });

  it("the nine actions of the spool and print entities are the covered ones", () => {
    expect([...covered].sort()).toEqual(actions.filter((a) => !PENDING_ACTIONS.includes(a)).sort());
    expect(covered.size).toBe(9);
    expect(PENDING_ACTIONS).toHaveLength(29);
  });
});
