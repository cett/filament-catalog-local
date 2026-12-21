import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { getDb, schema } from "@/db/client";
import { createApiToken } from "@/server/api-tokens/store";
import { saveRestEnabled } from "@/server/app-settings";
import { getCapability } from "@/server/capabilities";
import { handleRestRequest } from "@/server/rest/endpoint";
import { addSpoolEvent } from "@/server/stock";
import { newSpool } from "./capabilities-helpers";
import { spoolIdLeaks } from "./spool-id-leaks";

// The database id of a spool never leaves the server on the REST channel either: the SAME call sequence as the MCP sweep
// (mcp-no-spool-id.test.ts), through GET|POST /api/v1/<name>, with the SAME key finder (spool-id-leaks.ts).

const HOST = "127.0.0.1:3210";
let token: string;
beforeAll(() => {
  saveRestEnabled(true);
  token = createApiToken("agent-a").token;
});

/** One call over REST: a GET carries its input in the query (flat inputs only), a POST in the body. */
const call = async (name: string, args: Record<string, unknown> = {}) => {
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
  const text = await r.text();
  return { name, status: r.status, text, body: JSON.parse(text) as unknown };
};

describe("no REST answer shows the id of a spool", () => {
  it("every call that touches a spool answers without one, for a spool with an unusual id", async () => {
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
    // the previews, and the review answer of an event dated before a stored one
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
    answers.push(await call("spool_event_preview", { spool_code: s.code, change: "delete", event_id: last!.id }));
    const review = await call("spool_event_add", { spool_code: s.code, ...note("2026-04-05") });
    expect((review.body as { status: string }).status).toBe("review");
    answers.push(review);
    // the writers: a normal add, the apply of the delete (with a fresh preview), an update, a drying, a print
    answers.push(await call("spool_event_add", { spool_code: s.code, ...note("2026-05-01") }));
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
    answers.push(await call("spool_list"));
    answers.push(await call("profile_get", { profile_id: s.pid }));
    answers.push(await call("print_get", { print_id: (print.body as { id: number }).id }));

    for (const a of answers) {
      expect(a.status, `${a.name} answered ${a.status}: ${a.text}`).toBe(200);
      expect(spoolIdLeaks(a.body), `${a.name} shows the id of a spool`).toEqual([]);
    }
    // not vacuous: the answers carry the spool's code, so the key rule had spool objects to look at
    expect(answers.filter((a) => a.text.includes(s.code)).length).toBeGreaterThanOrEqual(answers.length - 1);
  });

  it("the finder does find an id in an answer that has one (so a green sweep is not a blind one)", async () => {
    const s = newSpool();
    const got = await call("spool_get", { spool_code: s.code });
    expect(spoolIdLeaks(got.body)).toEqual([]);
    const poisoned = { ...(got.body as object), spool: { code: s.code, id: s.id } };
    expect(spoolIdLeaks(poisoned)).toEqual(["$.spool.id"]);
  });
});
