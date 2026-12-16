import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import ComparePage from "@/app/compare/page";
import DataPage from "@/app/data/page";
import { tFor } from "@/i18n/core";
import { resolveDbFile } from "@/db/client";
import { audit } from "@/server/audit";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { profile } from "./helpers";
import { renderPage } from "./render-page";
import { routerStub } from "./next-stubs";

// The compare page and the Data page get their data from the server read functions; these cells show that what those
// functions answer reaches the page (the functions themselves are pinned in server-read-functions.test.ts).

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => routerStub(),
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

setSetting("language", "en");
const t = tFor("en");

afterEach(() => vi.unstubAllEnvs());

describe("the compare page shows the technical specs of the chosen profiles only", () => {
  it("a spec of a chosen profile is a row, and the spec of a profile that is not chosen is not", async () => {
    const spec = (label: string) => ({ key: `k-${label}`, label, value: 4.5, unit: "MPa" });
    const a = createProfile(profile({ sku: "CMP-A", productName: "Compare A" }), {}, { specs: [spec("Tensile of A")] });
    const b = createProfile(profile({ sku: "CMP-B", productName: "Compare B" }), {}, { specs: [spec("Tensile of B")] });
    const html = await renderPage(ComparePage({ searchParams: Promise.resolve({ ids: String(a) }) }));
    expect(html).toContain("Tensile of A");
    expect(html).not.toContain("Tensile of B");
    const both = await renderPage(ComparePage({ searchParams: Promise.resolve({ ids: `${a},${b}` }) }));
    expect(both).toContain("Tensile of A");
    expect(both).toContain("Tensile of B");
  });
});

describe("the Data page shows where the data lives", () => {
  const dataDir = () => path.dirname(resolveDbFile());

  it("shows the data folder, and names the upload folder only when it is outside the data folder", async () => {
    const inside = await renderPage(DataPage({ searchParams: Promise.resolve({}) }));
    expect(inside).toContain(dataDir());
    expect(inside).not.toContain(t("data.backup.uploadsFolder"));

    const outsideDir = path.join(dataDir(), "..", "uploads-outside-the-data-folder");
    vi.stubEnv("UPLOAD_DIR", outsideDir);
    const outside = await renderPage(DataPage({ searchParams: Promise.resolve({}) }));
    expect(outside).toContain(t("data.backup.uploadsFolder"));
    expect(outside).toContain(path.resolve(outsideDir));
  });

  it("pages the change log: the first page has the newest 25 events, the last page the oldest", async () => {
    for (let i = 1; i <= 62; i++) audit("profile", i, "create", `page-audit-evt-${String(i).padStart(2, "0")}`);
    const first = await renderPage(DataPage({ searchParams: Promise.resolve({}) }));
    expect(first).toContain("page-audit-evt-62");
    expect(first).toContain("page-audit-evt-38");
    // the 26th newest is number 37: it is on the second page
    expect(first).not.toContain("page-audit-evt-37");
    // page 3 of 25 holds the oldest 12 events: 12 down to 01
    const last = await renderPage(DataPage({ searchParams: Promise.resolve({ page: "3" }) }));
    expect(last).toContain("page-audit-evt-01");
    expect(last).toContain("page-audit-evt-12");
    expect(last).not.toContain("page-audit-evt-13");
  });
});
