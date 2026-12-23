import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { deleteDocumentAction, importFileAction, loadDemoAction, removeDemoAction, uploadAction } from "@/app/actions";
import { getDb, getSqlite, schema } from "@/db/client";
import { tFor } from "@/i18n/core";
import { hasDemo } from "@/server/demo";
import { IMPORT_MAX_BYTES, importDataFile } from "@/server/export/import-file";
import { execute } from "@/server/capabilities/execute";
import { documentCapabilities } from "@/server/capabilities/document";
import type { CapabilityContext } from "@/server/capabilities/types";
import { setSetting } from "@/server/settings";
import { newProfile } from "./capabilities-helpers";

// PARITY of the document, import and demo capabilities with their form actions: the same call through the action (FormData) and
// through the capability (base64 or text), on twins. The stored state and the flash or the report must be the same.

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));

beforeAll(() => setSetting("language", "en"));

const ctx: CapabilityContext = { source: "mcp", actor: "agent-a" };
const cap = (name: string) => documentCapabilities.find((c) => c.name === name)!;
const call = (name: string, input: unknown) => execute(cap(name), input, ctx);
const NO_FILE = new File([], "none.bin");
const PDF = Buffer.from("%PDF-1.4\n% neutral fixture\n%%EOF\n");
const PDF_B64 = PDF.toString("base64");

async function redirectOf(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (e) {
    const m = e instanceof Error ? /^REDIRECT:([\s\S]*)$/.exec(e.message) : null;
    if (m) return m[1];
    throw e;
  }
  throw new Error("the action did not redirect");
}
const flash = (url: string, kind: "ok" | "err") => {
  const m = new RegExp(`[?&]${kind}=([^&#]*)`).exec(url);
  return m ? decodeURIComponent(m[1]) : null;
};
const formWith = (o: Record<string, string>, file?: File) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(o)) fd.append(k, v);
  if (file) fd.append("file", file);
  return fd;
};

const documentsOf = (pid: number) => getDb().select().from(schema.documents).where(eq(schema.documents.profileId, pid)).all();
/** A stored document without its ids, its stored file name and its timestamps. */
const docShape = (pid: number) =>
  documentsOf(pid).map((d) => ({ kind: d.kind, originalName: d.originalName, mime: d.mime, sizeBytes: d.sizeBytes }));

describe("document_upload", () => {
  it("stores the same document as the upload form: the same kind, name, type and size", async () => {
    const pa = newProfile();
    const pb = newProfile();
    const file = new File([PDF], "datasheet.pdf", { type: "application/pdf" });
    const url = await redirectOf(() => uploadAction(formWith({ profileId: String(pa), kind: "tds" }, file)));
    expect(flash(url, "ok")).not.toBeNull();

    const r = await call("document_upload", { profile_id: pb, kind: "tds", file_name: "datasheet.pdf", content_base64: PDF_B64 });
    expect(r.ok).toBe(true);
    expect(docShape(pb)).toEqual(docShape(pa));
    expect(docShape(pb)).toHaveLength(1);
  });

  it("refuses a file that is not an image or a PDF, with the same message the form shows", async () => {
    const pa = newProfile();
    const url = await redirectOf(() =>
      uploadAction(formWith({ profileId: String(pa), kind: "photo" }, new File(["plain text"], "note.txt"))),
    );
    const r = await call("document_upload", {
      profile_id: pa,
      kind: "photo",
      file_name: "note.txt",
      content_base64: Buffer.from("plain text").toString("base64"),
    });
    expect(r.ok).toBe(false);
    expect(flash(url, "err")).toBe((r as { ok: false; error: { message: string } }).error.message);
    expect(docShape(pa)).toHaveLength(0);
  });

  it("refuses an unknown kind with invalid_input before anything is stored", async () => {
    const pa = newProfile();
    const r = await call("document_upload", { profile_id: pa, kind: "video", file_name: "a.pdf", content_base64: PDF_B64 });
    expect(r.ok).toBe(false);
    expect((r as { ok: false; error: { code: string } }).error.code).toBe("invalid_input");
    expect(docShape(pa)).toHaveLength(0);
  });
});

describe("document_delete", () => {
  it("removes the same document as the delete form, and asks for confirm first", async () => {
    const pa = newProfile();
    const pb = newProfile();
    await redirectOf(() => uploadAction(formWith({ profileId: String(pa), kind: "tds" }, new File([PDF], "a.pdf"))));
    await call("document_upload", { profile_id: pb, kind: "tds", file_name: "a.pdf", content_base64: PDF_B64 });
    const idA = documentsOf(pa)[0].id;
    const idB = documentsOf(pb)[0].id;

    const asked = await call("document_delete", { profile_id: pb, document_id: idB });
    expect((asked as { ok: false; error: { code: string } }).error.code).toBe("confirm_required");
    expect(docShape(pb)).toHaveLength(1);

    const done = await call("document_delete", { profile_id: pb, document_id: idB, confirm: true });
    expect(done.ok).toBe(true);
    const url = await redirectOf(() => deleteDocumentAction(formWith({ profileId: String(pa), documentId: String(idA) })));
    expect(flash(url, "ok")).not.toBeNull();
    expect(docShape(pa)).toEqual(docShape(pb));
    expect(docShape(pb)).toHaveLength(0);
  });
});

const csvOf = (sku: string) =>
  `manufacturer,brand,product_name,sku,material_family,material,color,diameter_mm,net_weight_g\nTestCo,TestFil,Test PLA,${sku},PLA,PLA,Black,1.75,1000\n`;

describe("data_import", () => {
  it("reports the same status line as the import form for the same kind of file", async () => {
    const url = await redirectOf(() => importFileAction(formWith({}, new File([csvOf("IMP-A")], "profiles.csv"))));
    const ok = flash(url, "ok");
    expect(ok).not.toBeNull();

    const r = await call("data_import", { file_name: "profiles.csv", content: csvOf("IMP-B"), confirm: true });
    expect(r.ok).toBe(true);
    const report = (r as { ok: true; value: { created: number; summary: string; errors: string[] } }).value;
    expect(report.summary).toBe(ok);
    expect(report.created).toBe(1);
    expect(report.errors).toEqual([]);
  });

  it("refuses an empty file and an unreadable one with the messages of the form", async () => {
    const empty = await redirectOf(() => importFileAction(formWith({}, NO_FILE)));
    const e = await call("data_import", { file_name: "none.bin", content: "", confirm: true });
    expect(flash(empty, "err")).toBe((e as { ok: false; error: { message: string } }).error.message);

    const broken = await redirectOf(() => importFileAction(formWith({}, new File(["{ not json"], "export.json"))));
    const u = await call("data_import", { file_name: "export.json", content: "{ not json", confirm: true });
    expect(u.ok).toBe(false);
    expect(flash(broken, "err")).toBe((u as { ok: false; error: { message: string } }).error.message);
  });

  it("asks for confirm first: an import is destructive", async () => {
    const r = await call("data_import", { file_name: "profiles.csv", content: csvOf("IMP-C") });
    expect((r as { ok: false; error: { code: string } }).error.code).toBe("confirm_required");
  });
});

describe("the import size limit is exactly 20 MiB", () => {
  it("refuses one byte over the limit and accepts a file of exactly the limit", () => {
    const en = tFor("en");
    const over = importDataFile("a.csv", Buffer.alloc(IMPORT_MAX_BYTES + 1, 0x20), en);
    expect(over).toEqual({ ok: false, refusal: "too_large" });
    // a blank file of the limit is read (and holds no profile): it is not refused for its size
    const atLimit = importDataFile("a.csv", Buffer.alloc(IMPORT_MAX_BYTES, 0x20), en);
    expect(atLimit.ok).toBe(true);
  });
});

describe("demo_load and demo_remove", () => {
  it("loads and removes the DEMO data through the same calls as the form actions", async () => {
    const loaded = await call("demo_load", {});
    expect(loaded.ok).toBe(true);
    expect(hasDemo()).toBe(true);

    const asked = await call("demo_remove", {});
    expect((asked as { ok: false; error: { code: string } }).error.code).toBe("confirm_required");
    expect(hasDemo()).toBe(true);

    const url = await redirectOf(() => removeDemoAction());
    expect(flash(url, "ok")).not.toBeNull();
    expect(hasDemo()).toBe(false);

    const again = await redirectOf(() => loadDemoAction());
    expect(flash(again, "ok")).not.toBeNull();
    expect(hasDemo()).toBe(true);
    const done = await call("demo_remove", { confirm: true });
    expect(done.ok).toBe(true);
    expect(hasDemo()).toBe(false);
  });

  it("a second demo_load is ok and loads nothing: no new profile, spool or purchase, and the log has only the row of the call (the docs say a repeat is harmless)", async () => {
    expect((await call("demo_remove", { confirm: true })).ok).toBe(true);
    const sqlite = getSqlite();
    const count = (t: string) => (sqlite.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n;
    // the data of the demo: what a repeat must not add again
    const rows = () => ["material_profiles", "spools", "purchases", "purchase_items", "print_profiles", "sources"].map(count);
    const empty = rows();

    const first = (await call("demo_load", {})) as { ok: true; value: { profiles: number } | null };
    expect(first.ok).toBe(true);
    expect(first.value?.profiles).toBeGreaterThan(0);
    const loaded = rows();
    expect(loaded[0]).toBe(empty[0]! + first.value!.profiles);

    const second = (await call("demo_load", {})) as { ok: true; value: unknown };
    expect(second.ok).toBe(true);
    // nothing was loaded: the answer is null and every count is the one after the first call
    expect(second.value).toBeNull();
    expect(rows()).toEqual(loaded);
    // the log: the executor leaves one row for any write that was called (here the repeat), and no demo-load row of a second load
    const logBefore = count("audit_events");
    expect((await call("demo_load", {})).ok).toBe(true);
    expect(rows()).toEqual(loaded);
    expect(count("audit_events")).toBe(logBefore + 1);
    const last = sqlite.prepare("SELECT action, summary FROM audit_events ORDER BY id DESC LIMIT 1").get() as {
      action: string;
      summary: string;
    };
    expect(last).toEqual({ action: "call", summary: "demo_load" });

    expect((await call("demo_remove", { confirm: true })).ok).toBe(true);
    expect(hasDemo()).toBe(false);
  });
});
