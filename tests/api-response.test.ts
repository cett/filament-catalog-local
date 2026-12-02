import { describe, expect, it } from "vitest";
import { CACHE_NO_STORE, json, jsonError } from "@/server/api-response";

const headersOf = (res: Response) => Object.fromEntries(res.headers.entries());

describe("json: exactly the status and headers that are asked for", () => {
  it("adds nothing by default: status 200, the JSON content type and no cache header", async () => {
    const res = json({ a: 1 });
    expect(res.status).toBe(200);
    expect(headersOf(res)).toEqual({ "content-type": "application/json" });
    expect(await res.json()).toEqual({ a: 1 });
  });

  it("takes the status as given, also an error status without any other header", () => {
    for (const status of [201, 400, 403, 404, 500, 503]) {
      const res = json({}, { status });
      expect(res.status).toBe(status);
      expect(headersOf(res)).toEqual({ "content-type": "application/json" });
    }
  });

  it("noStore adds Cache-Control: no-store, and noStore: false adds nothing", () => {
    expect(headersOf(json({}, { noStore: true }))).toEqual({ "content-type": "application/json", "cache-control": "no-store" });
    expect(headersOf(json({}, { noStore: false }))).toEqual({ "content-type": "application/json" });
    expect(CACHE_NO_STORE).toBe("no-store");
  });

  it("noStore keeps the status it is given with", () => {
    const res = json({ ok: false }, { status: 403, noStore: true });
    expect(res.status).toBe(403);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("further headers are added, and win over noStore when both name Cache-Control", () => {
    const own = json({}, { headers: { "X-Extra": "1" } });
    expect(headersOf(own)).toEqual({ "content-type": "application/json", "x-extra": "1" });
    const both = json({}, { noStore: true, headers: { "Cache-Control": "private, max-age=60", "X-Extra": "1" } });
    expect(both.headers.get("Cache-Control")).toBe("private, max-age=60");
    expect(both.headers.get("X-Extra")).toBe("1");
  });

  it("carries any JSON value as the body, not only objects", async () => {
    expect(await json(["a", 1]).json()).toEqual(["a", 1]);
    expect(await json(null).json()).toBeNull();
    expect(await json("text").json()).toBe("text");
  });
});

describe("jsonError: the error body of a route", () => {
  it("is { error } alone without a message, with the status and no cache header", async () => {
    const res = jsonError("not_found", 404);
    expect(res.status).toBe(404);
    expect(headersOf(res)).toEqual({ "content-type": "application/json" });
    expect(await res.json()).toEqual({ error: "not_found" });
  });

  it("adds the message under its own key when there is one", async () => {
    const res = jsonError("bad_format", 400, "format: json | csv-profiles | csv-spools");
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "bad_format", message: "format: json | csv-profiles | csv-spools" });
  });

  it("an empty message is still a message (only an absent one is left out)", async () => {
    expect(await jsonError("x", 400, "").json()).toEqual({ error: "x", message: "" });
  });

  it("the key order of the body is error first, message second, as the routes wrote it by hand", async () => {
    expect(await jsonError("x", 400, "m").text()).toBe('{"error":"x","message":"m"}');
    expect(await jsonError("x", 500).text()).toBe('{"error":"x"}');
  });
});
