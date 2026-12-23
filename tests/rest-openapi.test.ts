import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { getSqlite } from "@/db/client";
import { createApiToken } from "@/server/api-tokens/store";
import { saveRestEnabled } from "@/server/app-settings";
import { CAPABILITIES, SCHEMA_VERSION } from "@/server/capabilities";
import { toInputJsonSchema } from "@/server/capabilities/json-schema";
import { ERROR_CODES } from "@/server/error-codes";
import { exposedTools, handleMcpMessage } from "@/server/mcp/protocol";
import { handleRestRequest } from "@/server/rest/endpoint";
import { buildOpenApi, embed, errorResponseName, tagOf } from "@/server/rest/openapi";

// GET /api/v1/openapi.json and the describe of the REST channel. The file is generated from the EXPOSED set: the structural checks
// below read it back against the registry by hand (they do not trust the generator), the handler checks pin who may read it, and the
// describe checks prove that the REST channel hands the executor its exposed set (a writer that is not exposed is not listed).

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- a parsed document, walked by key
const HOST = "127.0.0.1:3210";

let token: string;
beforeEach(() => {
  getSqlite().prepare("DELETE FROM api_client_refs").run();
  getSqlite().prepare("DELETE FROM api_tokens").run();
  saveRestEnabled(true);
  token = createApiToken("agent-a").token;
});

const rest = (name: string, o: { method?: string; token?: string | null; query?: string } = {}) =>
  handleRestRequest(
    new Request(`http://${HOST}/api/v1/${name}${o.query ?? ""}`, {
      method: o.method ?? "GET",
      headers: { host: HOST, ...(o.token === null ? {} : { authorization: `Bearer ${o.token ?? token}` }) },
      body: o.method === "POST" ? "{}" : undefined,
    }),
    name,
  );

const doc = () => buildOpenApi(exposedTools(), SCHEMA_VERSION) as Json;

/** Every `$ref` of a value, and every key called `$schema`, found by a plain walk. */
function walk(v: unknown, refs: string[] = [], schemaKeys: string[] = [], path = "$") {
  if (Array.isArray(v)) v.forEach((x, i) => walk(x, refs, schemaKeys, `${path}[${i}]`));
  else if (v !== null && typeof v === "object")
    for (const [k, x] of Object.entries(v)) {
      if (k === "$ref" && typeof x === "string") refs.push(x);
      if (k === "$schema" || k === "$defs") schemaKeys.push(`${path}.${k}`);
      walk(x, refs, schemaKeys, `${path}.${k}`);
    }
  return { refs, schemaKeys };
}

describe("the generated file", () => {
  it("is OpenAPI 3.1 with the bearer scheme, the version, and the advisory note in its description", () => {
    const d = doc();
    expect(d.openapi).toBe("3.1.0");
    expect(d["x-schema-version"]).toBe(SCHEMA_VERSION);
    expect(d.info.version).toBe(SCHEMA_VERSION);
    expect(d.info.description).toContain("ADVISORY");
    expect(d.info.description).toContain("validation: advisory");
    expect(d.security).toEqual([{ bearer: [] }]);
    expect(d.components.securitySchemes.bearer).toEqual({ type: "http", scheme: "bearer" });
  });

  it("holds every exposed capability exactly once, with its own method, and no capability that is not exposed", () => {
    const d = doc();
    const exposed = exposedTools();
    expect(Object.keys(d.paths).sort()).toEqual(exposed.map((c) => `/api/v1/${c.name}`).sort());
    for (const cap of exposed) {
      const item = d.paths[`/api/v1/${cap.name}`] as Json;
      expect(Object.keys(item), cap.name).toEqual([cap.method.toLowerCase()]);
      const op = item[cap.method.toLowerCase()] as Json;
      expect(op.operationId).toBe(cap.name);
      expect(op.tags).toEqual([tagOf(cap.name)]);
      expect(op.summary).toBe(cap.description);
      expect(op["x-annotations"]).toEqual(cap.annotations);
    }
    const ids = Object.values(d.paths).map((p) => Object.values(p as Json)[0].operationId as string);
    expect(new Set(ids).size).toBe(ids.length);
    const hidden = CAPABILITIES.filter((c) => !exposed.includes(c));
    expect(hidden.length).toBeGreaterThan(0);
    for (const c of hidden) expect(JSON.stringify(d), c.name).not.toContain(`/api/v1/${c.name}"`);
  });

  it("a GET read has one query parameter per field of its input, required as the schema says; a POST has the schema as its body", () => {
    const d = doc();
    for (const cap of exposedTools()) {
      const op = d.paths[`/api/v1/${cap.name}`][cap.method.toLowerCase()] as Json;
      const input = toInputJsonSchema(cap.input) as Json;
      if (cap.method === "GET") {
        const props = Object.keys(input.properties ?? {});
        expect(
          (op.parameters as Json[]).map((p) => p.name),
          cap.name,
        ).toEqual(props);
        for (const p of op.parameters as Json[]) {
          expect(p.in).toBe("query");
          expect(p.required, `${cap.name}.${p.name}`).toBe(((input.required as string[]) ?? []).includes(p.name));
        }
        expect(op.requestBody).toBeUndefined();
      } else {
        // a POST has no query parameter; a write that takes a client_ref has the one optional Idempotency-Key header, and no other does
        if (cap.clientRef) {
          expect(op.parameters, cap.name).toEqual([
            expect.objectContaining({
              name: "Idempotency-Key",
              in: "header",
              required: false,
              schema: expect.objectContaining({ maxLength: 64 }),
            }),
          ]);
        } else {
          expect(op.parameters, cap.name).toBeUndefined();
        }
        const schema = op.requestBody.content["application/json"].schema as Json;
        expect(Object.keys(schema.properties ?? {}), cap.name).toEqual(Object.keys(input.properties ?? {}));
        expect(schema.required ?? []).toEqual(input.required ?? []);
      }
    }
  });

  it("has no $schema and no $defs inside it, and every $ref resolves from the document root", () => {
    const d = doc();
    const { refs, schemaKeys } = walk(d);
    expect(schemaKeys).toEqual([]);
    for (const ref of refs) {
      expect(ref.startsWith("#/"), ref).toBe(true);
      let at: unknown = d;
      for (const part of ref.slice(2).split("/")) at = (at as Json | undefined)?.[part];
      expect(at, `${ref} resolves`).toBeDefined();
    }
    expect(refs).toContain("#/components/schemas/Error");
  });

  it("describes the error: one shape, the codes of the table, and every status of the table on an operation (413 not on a GET)", () => {
    const d = doc();
    const err = d.components.schemas.Error as Json;
    expect(err.properties.error.properties.code.enum).toEqual(Object.keys(ERROR_CODES));
    expect(err.properties.error.required).toEqual(["code", "message"]);
    const statuses = [...new Set(Object.values(ERROR_CODES))].map(String);
    for (const cap of exposedTools()) {
      const op = d.paths[`/api/v1/${cap.name}`][cap.method.toLowerCase()] as Json;
      const expected = ["200", ...statuses.filter((s) => !(s === "413" && cap.method === "GET"))];
      expect(Object.keys(op.responses).sort(), cap.name).toEqual(expected.sort());
      for (const s of statuses.filter((s) => s !== "413" || cap.method !== "GET")) {
        // the status points at the shared response of the components, which names its codes and the one Error shape
        expect(op.responses[s]).toEqual({ $ref: `#/components/responses/${errorResponseName(Number(s))}` });
        const shared = d.components.responses[`Error${s}`] as Json;
        expect(shared.content["application/json"].schema).toEqual({ $ref: "#/components/schemas/Error" });
        for (const [code, status] of Object.entries(ERROR_CODES)) {
          if (String(status) === s) expect(shared.description, `${code} under ${s}`).toContain(code);
          else expect(shared.description, `${code} not under ${s}`).not.toContain(code);
        }
      }
    }
  });

  it("is generated, not stored: the same exposed set gives the same file, a smaller set a smaller one", () => {
    expect(JSON.stringify(doc())).toBe(JSON.stringify(doc()));
    const one = buildOpenApi(exposedTools().slice(0, 1), SCHEMA_VERSION) as Json;
    expect(Object.keys(one.paths)).toHaveLength(1);
  });

  it("moves the $defs of a schema to the components and rewrites its references; a reference it cannot move is refused", () => {
    const defs: Json = {};
    const moved = embed(
      { $schema: "x", $defs: { id: { type: "integer" } }, type: "object", properties: { a: { $ref: "#/$defs/id" } } },
      "op_in",
      defs,
    );
    expect(moved).toEqual({ type: "object", properties: { a: { $ref: "#/components/schemas/op_in__id" } } });
    expect(defs).toEqual({ op_in__id: { type: "integer" } });
    expect(() => embed({ properties: { a: { $ref: "#" } } }, "op_in", {})).toThrow(/cannot be moved/);
    expect(() => embed({ properties: { a: { $ref: "https://example.test/s.json" } } }, "op_in", {})).toThrow(/cannot be moved/);
  });
});

describe("GET /api/v1/openapi.json", () => {
  it("needs a token: the 401 is the one of every other path, and a wrong method is 405 only after it", async () => {
    const noToken = await rest("openapi.json", { token: null });
    expect(noToken.status).toBe(401);
    expect(await noToken.text()).toBe(await (await rest("spool_list", { token: null })).text());
    expect((await rest("openapi.json", { method: "POST", token: null })).status).toBe(401);
    const post = await rest("openapi.json", { method: "POST" });
    expect(post.status).toBe(405);
    expect(post.headers.get("allow")).toBe("GET");
  });

  it("answers 200 JSON, never cached, and the body is the file of the exposed set", async () => {
    const r = await rest("openapi.json");
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("content-type")).toContain("application/json");
    expect(await r.json()).toEqual(JSON.parse(JSON.stringify(doc())));
  });

  it("takes no parameter, and with the switch off it is the same 404 as any path", async () => {
    expect((await rest("openapi.json", { query: "?access_token=x" })).status).toBe(400);
    saveRestEnabled(false);
    const off = await rest("openapi.json");
    expect(off.status).toBe(404);
    expect(await off.text()).toBe(await (await rest("no_such_thing")).text());
  });
});

describe("describe over REST", () => {
  const mcpCatalog = async () => {
    const r = (await handleMcpMessage(
      { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "filament_describe", arguments: {} } },
      { source: "mcp", actor: "agent-a", tools: exposedTools() },
    )) as { result: { content: { text: string }[] } };
    return JSON.parse(r.result.content[0]!.text) as Json;
  };

  it("is the MCP describe but for the tool prefix: the same catalog of the same exposed set", async () => {
    const viaRest = (await (await rest("describe")).json()) as Json;
    const viaMcp = await mcpCatalog();
    expect(viaRest.tool_prefix).toBe("");
    expect(viaMcp.tool_prefix).toBe("filament_");
    const withoutPrefix = (c: Json) => Object.fromEntries(Object.entries(c).filter(([k]) => k !== "tool_prefix"));
    const restRest = withoutPrefix(viaRest);
    const restMcp = withoutPrefix(viaMcp);
    expect(restRest).toEqual(restMcp);
  });

  it("lists the exposed set and no writer that is not exposed: the REST channel hands the executor its exposed set", async () => {
    const viaRest = (await (await rest("describe")).json()) as Json;
    const names = (viaRest.capabilities as Json[]).map((c) => c.name as string);
    expect(names.sort()).toEqual(
      exposedTools()
        .map((c) => c.name)
        .sort(),
    );
    // the registry holds writers that are not exposed: a describe that fell back to the reads only would hide them too, so the
    // exposed daily writers must be there, and the hidden ones must not
    for (const w of ["print_add", "spool_update", "spool_dry_batch"]) expect(names, w).toContain(w);
    // the destructive ones are exposed; settings_catalog_save stays hidden for good (NOT_EXPOSED_TOOLS)
    for (const w of ["profile_delete", "spool_delete", "data_import"]) expect(names, w).toContain(w);
    expect(names).not.toContain("settings_catalog_save");
  });
});

describe("the pinned file", () => {
  it("is pinned: the whole OpenAPI document changes only on purpose (UPDATE_GOLDEN=1 regenerates it, in its own commit)", () => {
    const file = path.join(path.resolve(__dirname, ".."), "tests/golden/openapi.json");
    const actual = JSON.stringify(doc(), null, 2) + "\n";
    if (process.env.UPDATE_GOLDEN === "1") fs.writeFileSync(file, actual);
    expect(actual).toBe(fs.readFileSync(file, "utf8"));
  });
});
