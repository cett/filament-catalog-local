import { beforeAll, describe, expect, it, vi } from "vitest";
import DataPage from "@/app/data/page";
import { getDb, schema } from "@/db/client";
import { setSetting } from "@/server/settings";
import { routerStub } from "./next-stubs";
import { renderPage } from "./render-page";

// The source filter of the Data page, through the page itself: the rows, the range line and the page links all follow ONE filter, so
// a page of a filtered list and its total never disagree. The unit tests of the list and the count are in audit-source.test.ts.

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("@/app/actions", async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  return Object.fromEntries(Object.keys(real).map((k) => [k, `action:${k}`]));
});
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/data",
  useRouter: () => routerStub(),
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

type SP = { page?: string; size?: string; source?: string };
const page = async (sp: SP = {}) => renderPage(DataPage({ searchParams: Promise.resolve(sp) }));

/** 14 interface rows, 12 MCP rows by agent-a, 3 REST rows by agent-b. The summaries say which is which. */
beforeAll(() => {
  setSetting("language", "en");
  const rows = (n: number, source: "ui" | "mcp" | "rest", actor: string | null) =>
    Array.from({ length: n }, (_, i) => ({ entity: "system", action: "probe", summary: `${source} row ${i + 1}`, source, actor }));
  getDb()
    .insert(schema.auditEvents)
    .values([...rows(14, "ui", null), ...rows(12, "mcp", "agent-a"), ...rows(3, "rest", "agent-b")])
    .run();
});

const summaries = (html: string, source: string) => (html.match(new RegExp(`${source} row \\d+`, "g")) ?? []).length;
const range = (html: string) => /(\d+)-(\d+) \/ (\d+)/.exec(html)?.slice(1).map(Number);

describe("the Data page source filter", () => {
  it("shows every source, the Source column and the filter links when there is no filter", async () => {
    const html = await page({ size: "50" });
    expect(html).toContain("<th>Source</th>");
    expect(summaries(html, "ui")).toBe(14);
    expect(summaries(html, "mcp")).toBe(12);
    expect(summaries(html, "rest")).toBe(3);
    for (const label of ["All", "Interface", "MCP", "REST"]) expect(html).toContain(`>${label}</a>`);
    // "All" is the current filter
    expect(/aria-current="true"[^>]*>All</.test(html)).toBe(true);
  });

  it("an MCP filter shows only the MCP rows, and the range line counts only those", async () => {
    const html = await page({ source: "mcp", size: "10" });
    expect(summaries(html, "mcp")).toBe(10);
    expect(summaries(html, "ui")).toBe(0);
    expect(summaries(html, "rest")).toBe(0);
    expect(range(html)).toEqual([1, 10, 12]);
    expect(html).toContain("Page 1 of 2");
  });

  it("the second page of a filtered list holds the rest of that source, not rows of another one", async () => {
    const html = await page({ source: "mcp", size: "10", page: "2" });
    expect(summaries(html, "mcp")).toBe(2);
    expect(summaries(html, "ui") + summaries(html, "rest")).toBe(0);
    expect(range(html)).toEqual([11, 12, 12]);
  });

  it("the page and size links keep the filter, and the filter links reset the page", async () => {
    const html = await page({ source: "mcp", size: "10", page: "2" });
    expect(html).toContain("source=mcp");
    // Previous goes to page 1 of the same filter; the size links keep the filter too
    expect(
      /href="\/data\?source=mcp&(?:amp;)?size=10#data-audit"[^>]*>Previous/.test(html) ||
        /href="\/data\?source=mcp#data-audit"[^>]*>Previous/.test(html),
    ).toBe(true);
    // the REST filter link carries no page
    expect(html).toMatch(/href="\/data\?source=rest&(?:amp;)?size=10#data-audit"/);
    // "All" drops the filter
    expect(html).toMatch(/href="\/data\?size=10#data-audit"/);
  });

  it("a filter with no rows says so instead of showing an empty table", async () => {
    getDb().delete(schema.auditEvents).run();
    const html = await page({ source: "rest" });
    expect(html).toContain("No change log entries from this source.");
    expect(range(html)).toBeUndefined();
  });

  it.each(["web", "MCP", "", "mcp,rest"])("an unknown source %j is no filter", async (source) => {
    getDb()
      .insert(schema.auditEvents)
      .values([{ entity: "system", action: "probe", summary: "ui row 1", source: "ui", actor: null }])
      .run();
    const html = await page({ source });
    expect(summaries(html, "ui")).toBeGreaterThanOrEqual(1);
    expect(html).not.toContain("No change log entries from this source.");
  });
});
