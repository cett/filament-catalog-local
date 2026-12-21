import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { getDb, schema } from "@/db/client";
import {
  addNoteAction,
  addSourceAction,
  addSpoolAction,
  addSpoolEventAction,
  createPurchaseAction,
  deleteDocumentAction,
  deleteNoteAction,
  deletePrintProfileAction,
  deleteProfileAction,
  deletePurchaseAction,
  deleteSourceAction,
  deleteSpoolAction,
  importFileAction,
  loadDemoAction,
  removeDemoAction,
  savePrintProfileAction,
  saveProfileAction,
  updateSpoolAction,
  uploadAction,
} from "@/app/actions";
import { saveDryerAction, savePrinterAction } from "@/app/equipment-actions";
import { tFor } from "@/i18n/core";
import { AppError } from "@/i18n/errors";
import { DRYER_FIELDS, PRINTER_FIELDS } from "@/lib/equipment";
import { exportJson } from "@/server/export";
import { createProfile } from "@/server/profiles";
import { createPurchase } from "@/server/stock";
import { setSetting } from "@/server/settings";
import { profile } from "./helpers";

// The contract of the server actions towards the user, pinned BEFORE the action template is introduced: for every action
// the exact redirect URL, the exact revalidatePath calls and their ORDER, where an id is read (it decides between a thrown
// error and a ?err= flash), and the exact shape of the state a form action returns. Both mocks write to one log, so the
// order of "revalidate" and "redirect" is part of what is pinned. The older cells mock revalidatePath as a no-op, so nothing
// else pins which path is revalidated, or that it happens on the error branch too.

const log = vi.hoisted(() => [] as string[]);
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    log.push(`redirect ${url}`);
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => {
    log.push(`revalidate ${args.join(" ")}`);
  },
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));

type Outcome = { calls: string[]; redirect: string | null; thrown: unknown; value: unknown };

/** Runs an action with a clean log; a redirect is turned into the URL, any other throw is kept as it is. */
async function outcome(run: () => Promise<unknown>): Promise<Outcome> {
  log.length = 0;
  let thrown: unknown = null;
  let value: unknown;
  try {
    value = await run();
  } catch (e) {
    thrown = e;
  }
  const m = thrown instanceof Error ? /^REDIRECT:([\s\S]*)$/.exec(thrown.message) : null;
  return { calls: [...log], redirect: m ? m[1] : null, thrown: m ? null : thrown, value };
}

function form(values: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.append(k, v);
  return fd;
}

const t = tFor("en");
const enc = (key: string, params?: Record<string, string | number>) => encodeURIComponent(t(key, params));
const LAYOUT = "revalidate / layout";

beforeAll(() => setSetting("language", "en"));

const spoolBody = (pid: number) => ({
  profileId: String(pid),
  status: "sealed",
  initialWeightG: "1000",
  location: "Shelf 1",
  storageMethod: "box",
});
let seq = 0;

/** A profile with a note, a source, a print profile and a spool, made through the actions themselves. */
async function fx() {
  const pid = createProfile(profile({ sku: `CONTRACT-${++seq}` }));
  await outcome(() => addNoteAction(form({ profileId: String(pid), body: "n", notedAt: "2026-04-01" })));
  await outcome(() =>
    addSourceAction(form({ profileId: String(pid), url: "https://example.org/s", title: "T", sourceType: "manufacturer" })),
  );
  await outcome(() => savePrintProfileAction(form({ profileId: String(pid), name: "P", nozzleDiameterMm: "0.4" })));
  await outcome(() => addSpoolAction(form(spoolBody(pid))));
  const db = getDb();
  return {
    pid,
    noteId: db.select().from(schema.notes).where(eq(schema.notes.profileId, pid)).get()!.id,
    sourceId: db.select().from(schema.sources).where(eq(schema.sources.profileId, pid)).get()!.id,
    ppId: db.select().from(schema.printProfiles).where(eq(schema.printProfiles.profileId, pid)).get()!.id,
    spoolId: db.select().from(schema.spools).where(eq(schema.spools.profileId, pid)).get()!.id,
    // a purchase that exists: deleting one that does not is an error now, so the delete row needs a real one
    purchaseId: createPurchase({
      purchasedAt: "2026-04-01",
      seller: "Shop",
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
      // on a profile of its own: the profile of the other rows must keep its one spool and no purchase item
      items: [
        {
          profileId: createProfile(profile({ sku: `CONTRACT-BUY-${++seq}` })),
          variant: null,
          quantity: 1,
          unitPrice: 1000,
          shippingShare: 0,
          discountShare: 0,
        },
      ],
    }).purchaseId,
  };
}
type Fx = Awaited<ReturnType<typeof fx>>;

// ---- the actions that go through guard() ------------------------------------------------------

type Row = {
  name: string;
  /** the action, called with the form the row builds */
  run: (f: Fx) => Promise<unknown>;
  /** the redirect URL up to and including "ok=" / "err=" (the separator before it is part of what is pinned) */
  base: (f: Fx, kind: "ok" | "err") => string;
  hash: string;
  okKey: string;
  /** the form with ONE inner id (read inside the guarded callback) made invalid, or null when the action has none */
  badInner: ((f: Fx) => Record<string, string>) | null;
};

const sect = (f: Fx, kind: "ok" | "err") => `/filaments/${f.pid}?${kind}=`;

const GUARD_ROWS: Row[] = [
  {
    name: "addNote",
    run: (f) => addNoteAction(form({ profileId: String(f.pid), body: "b", notedAt: "2026-04-02" })),
    base: sect,
    hash: "#jegyzetek",
    okKey: "note.added",
    badInner: null,
  },
  {
    name: "deleteNote",
    run: (f) => deleteNoteAction(form({ profileId: String(f.pid), noteId: String(f.noteId) })),
    base: sect,
    hash: "#jegyzetek",
    okKey: "note.deleted",
    badInner: (f) => ({ profileId: String(f.pid), noteId: "abc" }),
  },
  {
    name: "addSource",
    run: (f) => addSourceAction(form({ profileId: String(f.pid), url: "https://example.org/x", title: "X", sourceType: "own" })),
    base: sect,
    hash: "#forrasok",
    okKey: "source.added",
    badInner: null,
  },
  {
    name: "deleteSource",
    run: (f) => deleteSourceAction(form({ profileId: String(f.pid), sourceId: String(f.sourceId) })),
    base: sect,
    hash: "#forrasok",
    okKey: "source.deleted",
    badInner: (f) => ({ profileId: String(f.pid), sourceId: "0" }),
  },
  {
    name: "savePrintProfile",
    run: (f) => savePrintProfileAction(form({ profileId: String(f.pid), name: "Q", nozzleDiameterMm: "0.6" })),
    base: sect,
    hash: "#profilok",
    okKey: "printProfile.saved",
    badInner: null,
  },
  {
    name: "deletePrintProfile",
    run: (f) => deletePrintProfileAction(form({ profileId: String(f.pid), printProfileId: String(f.ppId) })),
    base: sect,
    hash: "#profilok",
    okKey: "printProfile.deleted",
    badInner: (f) => ({ profileId: String(f.pid), printProfileId: "-1" }),
  },
  {
    name: "addSpool",
    run: (f) => addSpoolAction(form(spoolBody(f.pid))),
    base: sect,
    hash: "#keszlet",
    okKey: "spool.added",
    badInner: null,
  },
  {
    name: "updateSpool",
    run: (f) => updateSpoolAction(form({ ...spoolBody(f.pid), location: "Shelf 2", spoolId: String(f.spoolId) })),
    base: sect,
    hash: "#keszlet",
    okKey: "spool.updated",
    badInner: (f) => ({ ...spoolBody(f.pid), spoolId: "1.5" }),
  },
  {
    name: "deleteSpool",
    run: (f) => deleteSpoolAction(form({ profileId: String(f.pid), spoolId: String(f.spoolId) })),
    base: sect,
    hash: "#keszlet",
    okKey: "spool.deleted",
    badInner: (f) => ({ profileId: String(f.pid), spoolId: "" }),
  },
  {
    name: "addSpoolEvent (back to the spool section)",
    run: (f) =>
      addSpoolEventAction(
        form({ profileId: String(f.pid), spoolId: String(f.spoolId), type: "print_use", usedG: "50", note: "Tartó", at: "2026-05-01" }),
      ),
    base: sect,
    hash: "#keszlet",
    okKey: "spool.eventAdded",
    badInner: (f) => ({ profileId: String(f.pid), spoolId: "x", type: "print_use", usedG: "50" }),
  },
  {
    name: "addSpoolEvent (back to the catalog: a path that already has a query is joined with &, and has no hash)",
    run: (f) =>
      addSpoolEventAction(
        form({
          profileId: String(f.pid),
          spoolId: String(f.spoolId),
          type: "print_use",
          usedG: "50",
          note: "Tartó",
          at: "2026-05-01",
          returnTo: "/catalog?q=pla",
        }),
      ),
    base: (_f, kind) => `/catalog?q=pla&${kind}=`,
    hash: "",
    okKey: "spool.eventAdded",
    badInner: (f) => ({ profileId: String(f.pid), spoolId: "x", returnTo: "/catalog?q=pla" }),
  },
  {
    name: "addSpoolEvent (back to the catalog: a path without a query is joined with ?)",
    run: (f) =>
      addSpoolEventAction(
        form({
          profileId: String(f.pid),
          spoolId: String(f.spoolId),
          type: "print_use",
          usedG: "50",
          note: "Tartó",
          at: "2026-05-01",
          returnTo: "/catalog",
        }),
      ),
    base: (_f, kind) => `/catalog?${kind}=`,
    hash: "",
    okKey: "spool.eventAdded",
    badInner: (f) => ({ profileId: String(f.pid), spoolId: "x", returnTo: "/catalog" }),
  },
  {
    name: "deletePurchase",
    run: (f) => deletePurchaseAction(form({ id: String(f.purchaseId) })),
    base: (_f, kind) => `/purchases?${kind}=`,
    hash: "",
    okKey: "purchase.deleted",
    badInner: () => ({ id: "abc" }),
  },
];

describe("the actions that go through guard(): the redirect URL and the revalidation, on both branches", () => {
  it.each(GUARD_ROWS)("$name: success is a flash with the message, after revalidating the whole layout", async (row) => {
    const f = await fx();
    const o = await outcome(() => row.run(f));
    expect(o.thrown).toBeNull();
    expect(o.calls).toEqual([LAYOUT, `redirect ${row.base(f, "ok")}${enc(row.okKey)}${row.hash}`]);
  });

  const withInner = GUARD_ROWS.filter((r) => r.badInner !== null);
  it.each(withInner)(
    "$name: an invalid INNER id is caught, flashed as ?err= with the section hash, and the layout is revalidated",
    async (row) => {
      const f = await fx();
      const o = await outcome(() => deleteViaForm(row, f));
      expect(o.thrown).toBeNull();
      expect(o.calls).toEqual([LAYOUT, `redirect ${row.base(f, "err")}${enc("error.invalidId")}${row.hash}`]);
    },
  );

  it("an error of the service itself is flashed as ?err= with the hash, and the layout is revalidated on the error branch too", async () => {
    const f = await fx();
    const o = await outcome(() =>
      addSourceAction(form({ profileId: String(f.pid), url: "ftp://example.org", title: "Bad", sourceType: "own" })),
    );
    expect(o.thrown).toBeNull();
    expect(o.calls).toHaveLength(2);
    expect(o.calls[0]).toBe(LAYOUT);
    expect(o.calls[1]).toMatch(new RegExp(`^redirect /filaments/${f.pid}\\?err=[^#]+#forrasok$`));
  });

  it("the demo actions: loading goes to the catalog, removing to the Data page, no hash", async () => {
    const loaded = await outcome(() => loadDemoAction());
    expect(loaded.calls).toEqual([LAYOUT, `redirect /catalog?ok=${enc("demo.loaded")}`]);
    const removed = await outcome(() => removeDemoAction());
    expect(removed.calls).toEqual([LAYOUT, `redirect /data?ok=${enc("demo.removed")}`]);
  });

  it("the message is percent-encoded: accents and the separators of a query string cannot leak into the URL", async () => {
    setSetting("language", "hu");
    try {
      const f = await fx();
      const o = await outcome(() => addNoteAction(form({ profileId: String(f.pid), body: "b", notedAt: "2026-04-02" })));
      const hu = tFor("hu")("note.added");
      expect(o.calls).toEqual([LAYOUT, `redirect /filaments/${f.pid}?ok=${encodeURIComponent(hu)}#jegyzetek`]);
      expect(hu).not.toBe(t("note.added"));
      expect(o.redirect).not.toMatch(/[ áéíóöőúüű]/);
    } finally {
      setSetting("language", "en");
    }
  });
});

/** The row's "bad inner id" form goes to the row's action: the action is the one the row names, the form is the broken one. */
function deleteViaForm(row: Row, f: Fx): Promise<unknown> {
  const body = form(row.badInner!(f));
  const byName: Record<string, (fd: FormData) => Promise<unknown>> = {
    deleteNote: deleteNoteAction,
    deleteSource: deleteSourceAction,
    deletePrintProfile: deletePrintProfileAction,
    updateSpool: updateSpoolAction,
    deleteSpool: deleteSpoolAction,
    addSpoolEvent: addSpoolEventAction,
    deletePurchase: deletePurchaseAction,
  };
  const key = Object.keys(byName).find((k) => row.name.startsWith(k))!;
  return byName[key](body);
}

// ---- the id is read OUTSIDE the guard: a bad value throws, there is no flash and no revalidation ----

describe("where an id is read decides between a thrown error and a flash: the OUTER id throws, nothing is redirected or revalidated", () => {
  const BAD = ["abc", "0", "-3", "1.5", ""];
  const outer: [string, (bad: string, f: Fx) => Promise<unknown>][] = [
    ["addNote", (bad) => addNoteAction(form({ profileId: bad, body: "b" }))],
    ["deleteNote", (bad, f) => deleteNoteAction(form({ profileId: bad, noteId: String(f.noteId) }))],
    ["addSource", (bad) => addSourceAction(form({ profileId: bad, url: "https://example.org/x", title: "X", sourceType: "own" }))],
    ["deleteSource", (bad, f) => deleteSourceAction(form({ profileId: bad, sourceId: String(f.sourceId) }))],
    ["savePrintProfile", (bad) => savePrintProfileAction(form({ profileId: bad, name: "Q" }))],
    ["deletePrintProfile", (bad, f) => deletePrintProfileAction(form({ profileId: bad, printProfileId: String(f.ppId) }))],
    ["addSpool", (bad, f) => addSpoolAction(form({ ...spoolBody(f.pid), profileId: bad }))],
    ["updateSpool", (bad, f) => updateSpoolAction(form({ ...spoolBody(f.pid), profileId: bad, spoolId: String(f.spoolId) }))],
    ["deleteSpool", (bad, f) => deleteSpoolAction(form({ profileId: bad, spoolId: String(f.spoolId) }))],
    [
      "addSpoolEvent",
      (bad, f) => addSpoolEventAction(form({ profileId: bad, spoolId: String(f.spoolId), type: "print_use", usedG: "5", note: "Tartó" })),
    ],
    ["deleteDocument", (bad) => deleteDocumentAction(form({ profileId: bad, documentId: "1" }))],
    ["upload", (bad) => uploadAction(form({ profileId: bad, kind: "tds" }))],
    ["deleteProfile (its own id field)", (bad) => deleteProfileAction(form({ id: bad }))],
  ];

  it.each(outer)("%s: a bad profile id is an AppError(error.invalidId) and nothing else happens", async (_name, call) => {
    const f = await fx();
    for (const bad of BAD) {
      const o = await outcome(() => call(bad, f));
      expect(o.redirect, `value ${JSON.stringify(bad)}`).toBeNull();
      expect(o.thrown).toBeInstanceOf(AppError);
      expect((o.thrown as AppError).key).toBe("error.invalidId");
      expect(o.calls, `value ${JSON.stringify(bad)}`).toEqual([]);
    }
  });

  it("savePrintProfile reads a printProfileId that is present BEFORE the guard: a bad one throws, an empty one means a new print profile", async () => {
    const f = await fx();
    const bad = await outcome(() => savePrintProfileAction(form({ profileId: String(f.pid), printProfileId: "abc", name: "Q" })));
    expect(bad.thrown).toBeInstanceOf(AppError);
    expect(bad.calls).toEqual([]);
    const fresh = await outcome(() => savePrintProfileAction(form({ profileId: String(f.pid), printProfileId: "", name: "R" })));
    expect(fresh.calls).toEqual([LAYOUT, `redirect /filaments/${f.pid}?ok=${enc("printProfile.saved")}#profilok`]);
  });
});

// ---- the three actions that build their own flow -----------------------------------------------

describe("deleteProfile, upload and import keep their own flow", () => {
  it("deleteProfile: the layout is revalidated BEFORE the redirect, to the catalog on success, to the profile on a failure", async () => {
    const pid = createProfile(profile({ sku: "DEL-OK" }));
    const ok = await outcome(() => deleteProfileAction(form({ id: String(pid) })));
    expect(ok.calls).toEqual([LAYOUT, `redirect /catalog?ok=${enc("profile.deleted")}`]);

    const missing = await outcome(() => deleteProfileAction(form({ id: "999999" })));
    expect(missing.calls).toEqual([LAYOUT, `redirect /filaments/999999?err=${enc("profile.error.notFound")}`]);

    const f = await fx();
    const held = await outcome(() => deleteProfileAction(form({ id: String(f.pid) })));
    expect(held.calls).toEqual([LAYOUT, `redirect /filaments/${f.pid}?err=${enc("profile.error.hasStock", { spools: 1, items: 0 })}`]);
  });

  it("upload: only the profile's own page is revalidated (NOT the layout), on both branches, with the documents hash", async () => {
    const f = await fx();
    const none = await outcome(() => uploadAction(form({ profileId: String(f.pid), kind: "tds" })));
    expect(none.calls).toEqual([`revalidate /filaments/${f.pid}`, `redirect /filaments/${f.pid}?err=${enc("common.noFile")}#dokumentumok`]);

    const fd = form({ profileId: String(f.pid), kind: "tds" });
    fd.append("file", new File([new Uint8Array([...Buffer.from("%PDF-1.7\n")])], "sheet.pdf"));
    const ok = await outcome(() => uploadAction(fd));
    expect(ok.calls).toEqual([`revalidate /filaments/${f.pid}`, `redirect /filaments/${f.pid}?ok=${enc("upload.done")}#dokumentumok`]);

    // deleting the document goes through guard(): the layout, the same hash
    const doc = getDb().select().from(schema.documents).where(eq(schema.documents.profileId, f.pid)).get()!;
    const gone = await outcome(() => deleteDocumentAction(form({ profileId: String(f.pid), documentId: String(doc.id) })));
    expect(gone.calls).toEqual([LAYOUT, `redirect /filaments/${f.pid}?ok=${enc("document.deleted")}#dokumentumok`]);
    const badDoc = await outcome(() => deleteDocumentAction(form({ profileId: String(f.pid), documentId: "abc" })));
    expect(badDoc.calls).toEqual([LAYOUT, `redirect /filaments/${f.pid}?err=${enc("error.invalidId")}#dokumentumok`]);
  });

  it("import: the layout is revalidated and the Data page gets the outcome, for no file, a file that is too large, an unreadable one and a good one", async () => {
    const noFile = await outcome(() => importFileAction(form({})));
    expect(noFile.calls).toEqual([LAYOUT, `redirect /data?err=${enc("common.noFile")}`]);

    const big = form({});
    big.append("file", new File([new Uint8Array(20 * 1024 * 1024 + 1)], "big.json"));
    expect((await outcome(() => importFileAction(big))).calls).toEqual([LAYOUT, `redirect /data?err=${enc("data.import.tooLarge")}`]);

    const broken = form({});
    broken.append("file", new File(["{ not json"], "export.json"));
    expect((await outcome(() => importFileAction(broken))).calls).toEqual([LAYOUT, `redirect /data?err=${enc("data.import.unreadable")}`]);

    const good = form({});
    good.append("file", new File([JSON.stringify(exportJson())], "export.json"));
    const ok = await outcome(() => importFileAction(good));
    expect(ok.calls).toHaveLength(2);
    expect(ok.calls[0]).toBe(LAYOUT);
    expect(ok.calls[1].startsWith("redirect /data?ok=")).toBe(true);
  });
});

// ---- the form-state actions: the exact shape of what they return ------------------------------

const rawOf = (fd: FormData) => {
  const raw: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (typeof v === "string") raw[k] = v;
  return raw;
};
const profileForm = (over: Record<string, string> = {}) =>
  form({ ...Object.fromEntries(Object.entries(profile()).map(([k, v]) => [`f.${k}`, String(v ?? "")])), ...over });
const syntaxMessage = (() => {
  try {
    JSON.parse("not json");
  } catch (e) {
    return (e as Error).message;
  }
  throw new Error("unreachable");
})();

describe("saveProfileAction: the state it returns and what it does on success", () => {
  it("invalid specs: the translated message and ALL the string entries of the form, no ok key, nothing revalidated", async () => {
    const fd = profileForm({ specs: '[{"nope":1}]', extra: "kept" });
    fd.append("file", new File(["x"], "f.txt"));
    const o = await outcome(() => saveProfileAction({ errors: [] }, fd));
    expect(o.value).toStrictEqual({ errors: [t("profile.error.invalidSpecs")], values: rawOf(fd) });
    expect((o.value as { values: Record<string, string> }).values).not.toHaveProperty("file");
    expect(o.calls).toEqual([]);
  });

  it("specs that are not JSON: the raw SyntaxError message reaches the user (pinned, not fixed)", async () => {
    const fd = profileForm({ specs: "not json" });
    const o = await outcome(() => saveProfileAction({ errors: [] }, fd));
    expect(o.value).toStrictEqual({ errors: [syntaxMessage], values: rawOf(fd) });
    expect(o.calls).toEqual([]);
  });

  it("a validation error (Zod): a list of messages, the values, exactly the two keys", async () => {
    const fd = form({ "f.manufacturer": "", "f.productName": "", specs: "[]" });
    const o = await outcome(() => saveProfileAction({ errors: [] }, fd));
    const state = o.value as { errors: string[]; values: Record<string, string> };
    expect(Object.keys(state).sort()).toEqual(["errors", "values"]);
    expect(state.errors.length).toBeGreaterThan(0);
    expect(state.errors.every((e) => typeof e === "string" && e.length > 0)).toBe(true);
    expect(state.values).toStrictEqual(rawOf(fd));
    expect(o.calls).toEqual([]);
  });

  it("an AppError of the service (a profile that does not exist): its translated message, the values", async () => {
    const fd = profileForm({ id: "999999", specs: "[]" });
    const o = await outcome(() => saveProfileAction({ errors: [] }, fd));
    expect(o.value).toStrictEqual({ errors: [t("profile.error.notFound")], values: rawOf(fd) });
    expect(o.calls).toEqual([]);
  });

  it("success REJECTS with the redirect (it is not caught and turned into an error list), after exactly one layout revalidation", async () => {
    const created = await outcome(() => saveProfileAction({ errors: [] }, profileForm({ "f.sku": "STATE-NEW", specs: "[]" })));
    expect(created.value).toBeUndefined();
    const id = getDb().select().from(schema.materialProfiles).where(eq(schema.materialProfiles.sku, "STATE-NEW")).get()!.id;
    expect(created.calls).toEqual([LAYOUT, `redirect /filaments/${id}?ok=${enc("profile.saved")}`]);

    const updated = await outcome(() =>
      saveProfileAction({ errors: [] }, profileForm({ id: String(id), "f.sku": "STATE-NEW", specs: "[]" })),
    );
    expect(updated.calls).toEqual([LAYOUT, `redirect /filaments/${id}?ok=${enc("profile.saved")}`]);
  });
});

describe("createPurchaseAction: the state it returns and what it does on success", () => {
  const item = (profileId: number | string) => ({
    profileId,
    variant: "",
    quantity: "1",
    unitPrice: "100",
    shippingShare: "",
    discountShare: "",
  });

  it("no profile picked: the translated message of the item, the values, exactly the two keys, nothing revalidated", async () => {
    const fd = form({ seller: "Shop", items: JSON.stringify([item(0)]) });
    const o = await outcome(() => createPurchaseAction({ errors: [] }, fd));
    expect(o.value).toStrictEqual({ errors: [t("purchase.error.pickProfile")], values: rawOf(fd) });
    expect(o.calls).toEqual([]);
  });

  it("items that are not JSON: the raw SyntaxError message (pinned, not fixed)", async () => {
    const fd = form({ seller: "Shop", items: "not json" });
    const o = await outcome(() => createPurchaseAction({ errors: [] }, fd));
    expect(o.value).toStrictEqual({ errors: [syntaxMessage], values: rawOf(fd) });
  });

  it("success REJECTS with the redirect, after exactly one layout revalidation", async () => {
    const pid = createProfile(profile({ sku: "PURCHASE-STATE" }));
    const fd = form({
      purchasedAt: "2026-05-02",
      seller: "Shop",
      currency: "HUF",
      location: "Shelf 2",
      items: JSON.stringify([item(pid)]),
    });
    const o = await outcome(() => createPurchaseAction({ errors: [] }, fd));
    expect(o.value).toBeUndefined();
    expect(o.calls).toEqual([LAYOUT, `redirect /purchases?ok=${enc("purchase.created")}`]);
  });
});

describe("savePrinterAction and saveDryerAction: the state, with only the DECLARED fields as values", () => {
  const EMPTY = { ok: false, errors: [] as string[] };
  const cases: {
    name: string;
    save: typeof savePrinterAction;
    fields: readonly { key: string }[];
    good: Record<string, string>;
    bad: Record<string, string>;
  }[] = [
    {
      name: "printer",
      save: savePrinterAction,
      fields: PRINTER_FIELDS,
      good: { name: "Printer A", maxNozzleC: "300", maxBedC: "100" },
      bad: { name: "Too hot", maxNozzleC: "9999" },
    },
    {
      name: "dryer",
      save: saveDryerAction,
      fields: DRYER_FIELDS,
      good: { name: "Dryer A", minC: "40", maxC: "65" },
      bad: { name: "Too hot", maxC: "9999" },
    },
  ];

  it.each(cases)("$name: success is exactly {ok:true, errors:[]} and the layout is revalidated once", async (c) => {
    const o = await outcome(() => c.save(EMPTY, form(c.good)));
    expect(o.value).toStrictEqual({ ok: true, errors: [] });
    expect(o.calls).toEqual([LAYOUT]);
  });

  it.each(cases)(
    "$name: a failure is {ok:false, errors, values} with a value per declared field, a stray entry left out, nothing revalidated",
    async (c) => {
      const fd = form({ ...c.bad, stray: "not a field" });
      fd.append("file", new File(["x"], "f.txt"));
      const o = await outcome(() => c.save(EMPTY, fd));
      expect(o.value).toStrictEqual({ ok: false, errors: expect.any(Array), values: expect.any(Object) });
      const state = o.value as { errors: string[]; values: Record<string, string> };
      expect(state.errors.length).toBeGreaterThan(0);
      expect(Object.keys(state.values).sort()).toEqual(c.fields.map((f) => f.key).sort());
      expect(state.values.name).toBe("Too hot");
      expect(state.values).not.toHaveProperty("stray");
      expect(Object.values(state.values).every((v) => typeof v === "string")).toBe(true);
      expect(o.calls).toEqual([]);
    },
  );
});
