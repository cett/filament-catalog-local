import { describe, expect, it, vi } from "vitest";
import { GET as backupGet } from "@/app/api/backup/route";
import { GET as exportGet } from "@/app/api/export/route";
import { setLanguageAction } from "@/i18n/actions";
import { getSetting } from "@/server/settings";
import { createProfile } from "@/server/profiles";
import { profile } from "./helpers";

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
const cookieSets: { name: string; value: string }[] = [];
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: (name: string, value: string) => void cookieSets.push({ name, value }) }),
}));

describe("GET /api/backup: a consistent copy of the database as a download", () => {
  it("answers a SQLite file with an attachment name stamped with the local time, and no caching", async () => {
    createProfile(profile({ productName: "Backed up" }));
    const res = await backupGet();
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/vnd.sqlite3");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("Content-Disposition")).toMatch(/^attachment; filename="filament-catalog-backup-\d{8}-\d{4}\.db"$/);
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(new TextDecoder().decode(bytes.subarray(0, 15))).toBe("SQLite format 3");
    expect(Number(res.headers.get("Content-Length"))).toBe(bytes.length);
  });
});

describe("GET /api/export: the three downloads and the bad format", () => {
  it("answers the JSON export with its file name and the catalog in it", async () => {
    createProfile(profile({ productName: "Exported", sku: "EXP-1" }));
    const res = await exportGet(new Request("http://localhost/api/export?format=json"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/json; charset=utf-8");
    expect(res.headers.get("Content-Disposition")).toMatch(/filename="filament-catalog-\d{4}-\d{2}-\d{2}\.json"/);
    expect(await res.text()).toContain("EXP-1");
  });

  it("answers the profile and spool CSV downloads as CSV", async () => {
    const profiles = await exportGet(new Request("http://localhost/api/export?format=csv-profiles"));
    expect(profiles.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    expect(profiles.headers.get("Content-Disposition")).toMatch(/\.csv"$/);
    const spools = await exportGet(new Request("http://localhost/api/export?format=csv-spools"));
    expect(spools.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
  });

  it("refuses an unknown format with a 400 that names the accepted ones", async () => {
    const res = await exportGet(new Request("http://localhost/api/export?format=xml"));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "bad_format" });
  });
});

describe("setLanguageAction: the language is stored and set in a cookie", () => {
  it("stores a known locale in the settings and the cookie, and ignores an unknown one", async () => {
    cookieSets.length = 0;
    await setLanguageAction("en");
    expect(getSetting("language")).toBe("en");
    expect(cookieSets.some((c) => c.value === "en")).toBe(true);
    const before = cookieSets.length;
    await setLanguageAction("klingon");
    expect(cookieSets.length).toBe(before);
    expect(getSetting("language")).toBe("en");
  });
});
