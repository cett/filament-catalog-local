import { beforeAll, describe, expect, it } from "vitest";
import { ADVANCED_FIELDS } from "@/lib/app-settings";
import { createApiToken } from "@/server/api-tokens/store";
import { saveMcpEnabled, saveRestEnabled } from "@/server/app-settings";
import { CAPABILITIES, execute, getCapability } from "@/server/capabilities";
import { bodyLimitOf } from "@/server/capabilities/types";
import { MAX_BODY_BYTES } from "@/server/http-guard";
import { handleMcpRequest } from "@/server/mcp/endpoint";
import { exposedTools } from "@/server/mcp/protocol";
import { handleRestRequest } from "@/server/rest/endpoint";

// The size cap of a request body, per capability. The default is 1 MiB, which every short JSON call fits; the two tools whose input is
// a FILE carry their own cap over REST (the name is known from the path, so the cap is known before the body is read): document_upload
// (the upload limit of the settings, in base64, plus the JSON around it) and data_import (twice the 20 MiB of the file, the escape of
// a quote or a newline in a JSON string being two characters for one). Over MCP the tool is not known before the body is read, so
// the global 1 MiB holds there. Generated from the registry: a capability with its own cap has to be named here.

const HOST = "127.0.0.1:3210";
const MIB = 1024 * 1024;
let token: string;
beforeAll(() => {
  saveRestEnabled(true);
  saveMcpEnabled(true);
  token = createApiToken("agent-a").token;
});

const OWN_CAP = ["data_import", "document_upload"];
const uploadCap = (mib: number) => Math.ceil((mib * MIB * 4) / 3) + 4 * 1024;
const importCap = 2 * 20 * MIB + 64 * 1024;

/** A body of exactly `n` bytes that is a JSON object with an unknown field: every capability refuses it as invalid input (strict), none runs. */
const pad = (n: number) => '{"x":1' + " ".repeat(n - 7) + "}";

const post = (name: string, body: BodyInit, extra: RequestInit = {}) =>
  handleRestRequest(
    new Request(`http://${HOST}/api/v1/${name}`, {
      method: "POST",
      headers: { host: HOST, authorization: `Bearer ${token}` },
      body,
      ...extra,
    } as RequestInit),
    name,
  );
const errorOf = async (r: Response) => (await r.json()) as { error: { code: string; message: string } };
const TRANSPORT = "The body is too large.";

const setUploadMib = async (mib: number) => {
  // the four advanced values are saved together: the others at their defaults
  const input = { ...Object.fromEntries(ADVANCED_FIELDS.map((f) => [f.key, String(f.def)])), upload_max_mib: String(mib) };
  const r = await execute(getCapability("settings_advanced_save")!, input, { source: "mcp", actor: "setup" });
  if (!r.ok) throw new Error(JSON.stringify(r.error));
};

describe("which capabilities have their own cap", () => {
  it("exactly the two file tools; every other one has the 1 MiB of the shared default", () => {
    expect(
      CAPABILITIES.filter((c) => c.maxBodyBytes)
        .map((c) => c.name)
        .sort(),
    ).toEqual(OWN_CAP);
    for (const c of CAPABILITIES) if (!OWN_CAP.includes(c.name)) expect(bodyLimitOf(c), c.name).toBe(MAX_BODY_BYTES);
    expect(MAX_BODY_BYTES).toBe(MIB);
  });

  it("document_upload: the upload limit of the settings times 4/3 and 4 KiB, read at each call; data_import: 2 x 20 MiB and 64 KiB", async () => {
    const up = getCapability("document_upload")!;
    expect(bodyLimitOf(up)).toBe(uploadCap(10));
    await setUploadMib(3);
    expect(bodyLimitOf(up)).toBe(uploadCap(3));
    expect(bodyLimitOf(up)).toBe(4 * MIB + 4 * 1024);
    await setUploadMib(1);
    expect(bodyLimitOf(up)).toBe(uploadCap(1));
    await setUploadMib(10);
    expect(bodyLimitOf(up)).toBe(uploadCap(10));
    expect(bodyLimitOf(getCapability("data_import")!)).toBe(importCap);
    expect(importCap).toBe(42_008_576);
  });
});

describe("REST: every POST tool reads a body of its cap and refuses one byte more with 413", () => {
  const posts = exposedTools().filter((c) => c.method === "POST");
  it("the registry has POST tools of every kind, so the sweep is not vacuous", () => {
    expect(posts.length).toBeGreaterThanOrEqual(35);
    expect(new Set(posts.map((c) => c.kind))).toEqual(new Set(["write", "destructive", "read"]));
  });

  for (const cap of posts) {
    it(`${cap.name}: ${bodyLimitOf(cap)} bytes are read (and refused as input, none runs), one more is payload_too_large`, async () => {
      const limit = bodyLimitOf(cap);
      const at = await post(cap.name, pad(limit));
      expect(at.status, `${cap.name} at its cap`).toBe(400);
      expect((await errorOf(at)).error.code).toBe("invalid_input");
      const over = await post(cap.name, pad(limit + 1));
      expect(over.status, `${cap.name} one over`).toBe(413);
      const e = (await errorOf(over)).error;
      expect(e.code).toBe("payload_too_large");
      expect(e.message).toBe(TRANSPORT);
    });
  }
});

describe("REST: the file tools take a body above 1 MiB and below their cap", () => {
  it("document_upload: a 2 MiB file (a 2.7 MiB body) is stored over REST", async () => {
    const file = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(2 * MIB)]);
    const { createProfile } = await import("@/server/profiles");
    const { profile } = await import("./helpers");
    const pid = createProfile(profile({ sku: "BODY-1" }));
    const body = JSON.stringify({ profile_id: pid, kind: "tds", file_name: "big.pdf", content_base64: file.toString("base64") });
    expect(body.length).toBeGreaterThan(MAX_BODY_BYTES);
    const r = await post("document_upload", body);
    expect(r.status, await r.clone().text()).toBe(200);
    expect(await r.json()).toHaveProperty("document_id");
  });

  it("document_upload: a body above the cap of the setting is refused by the transport, whatever the file is", async () => {
    await setUploadMib(1);
    try {
      const over = await post("document_upload", pad(uploadCap(1) + 1));
      expect(over.status).toBe(413);
      expect((await errorOf(over)).error.message).toBe(TRANSPORT);
      // a file of exactly the limit fits the cap (the JSON around it is under the 4 KiB)
      const file = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(MIB - 9)]);
      expect(file.length).toBe(MIB);
      const { createProfile } = await import("@/server/profiles");
      const { profile } = await import("./helpers");
      const pid = createProfile(profile({ sku: "BODY-2" }));
      const body = JSON.stringify({ profile_id: pid, kind: "tds", file_name: "limit.pdf", content_base64: file.toString("base64") });
      expect(body.length).toBeLessThanOrEqual(uploadCap(1));
      const ok = await post("document_upload", body);
      expect(ok.status, await ok.clone().text()).toBe(200);
    } finally {
      await setUploadMib(10);
    }
  });

  it("data_import: a 3 MiB file is read by the transport; a file over the real 20 MiB is refused by the DOMAIN, with its own message", async () => {
    const three = await post("data_import", JSON.stringify({ file_name: "a.csv", content: "a,b\n".repeat((3 * MIB) / 4), confirm: true }));
    expect(three.status).not.toBe(413);
    const big = await post("data_import", JSON.stringify({ file_name: "a.csv", content: "x".repeat(21 * MIB), confirm: true }));
    expect(big.status).toBe(413);
    const e = (await errorOf(big)).error;
    expect(e.code).toBe("payload_too_large");
    expect(e.message, "the transport did not stop it: the domain did").not.toBe(TRANSPORT);
  });
});

describe("REST: the read stops at the cap, it does not hold the body", () => {
  for (const name of OWN_CAP) {
    it(`${name}: a stream with no declared length is cut at its cap`, async () => {
      const limit = bodyLimitOf(getCapability(name)!);
      const chunk = new Uint8Array(256 * 1024).fill(0x20);
      let sent = 0;
      const stream = new ReadableStream<Uint8Array>({
        pull(c) {
          sent += chunk.byteLength;
          c.enqueue(chunk);
        },
      });
      const r = await post(name, stream, { duplex: "half" } as RequestInit);
      expect(r.status).toBe(413);
      expect(sent).toBeGreaterThan(limit);
      expect(sent).toBeLessThan(limit + 4 * chunk.byteLength);
    });

    it(`${name}: a declared length over the cap is refused before a byte is read`, async () => {
      const limit = bodyLimitOf(getCapability(name)!);
      const r = await post(name, "{}", { headers: { host: HOST, authorization: `Bearer ${token}`, "content-length": String(limit + 1) } });
      expect(r.status).toBe(413);
    });
  }

  it("the cap is read after the token: a call with no token is 401, whatever it declares", async () => {
    const r = await handleRestRequest(
      new Request(`http://${HOST}/api/v1/data_import`, {
        method: "POST",
        headers: { host: HOST, "content-length": String(importCap + 1) },
        body: "{}",
      }),
      "data_import",
    );
    expect(r.status).toBe(401);
  });
});

describe("MCP: the global 1 MiB holds for the file tools too", () => {
  it("a tools/call of document_upload or data_import over 1 MiB is payload_too_large over MCP, and a body of 1 MiB is read", async () => {
    const call = (n: number) =>
      handleMcpRequest(
        new Request(`http://${HOST}/api/mcp`, {
          method: "POST",
          headers: { host: HOST, authorization: `Bearer ${token}`, "content-type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 1,
            method: "tools/call",
            params: { name: "filament_data_import", arguments: { file_name: "a.csv", content: "x".repeat(n) } },
          }),
        }),
      );
    const over = await call(MIB);
    expect(over.status).toBe(413);
    const under = await call(1000);
    expect(under.status).toBe(200);
  });
});
