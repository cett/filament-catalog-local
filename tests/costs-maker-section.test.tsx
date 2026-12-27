import { beforeAll, describe, expect, it, vi } from "vitest";
import CostsPage from "@/app/costs/page";
import { execute, getCapability } from "@/server/capabilities";
import { parseParams } from "@/server/costs/params";
import { createProfile } from "@/server/profiles";
import { addSpoolEvent, createPurchase } from "@/server/stock";
import { todayIso } from "@/lib/format";
import { profile } from "./helpers";
import { renderPage } from "./render-page";
import { routerStub } from "./next-stubs";

// The maker section of the Costs page, on the whole page: where it stands, what a line shows, where its link goes, and that
// its lines are the capability's.

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/costs",
  useRouter: () => routerStub(),
  useSearchParams: () => new URLSearchParams(),
}));

const noEv = { remainingG: null, usedG: null, isEstimate: false, dryTempC: null, dryHours: null, newStatus: null, note: null };
/** A maker name with a space and an "&": the link has to carry it through the address unchanged. */
const AMP = "Smith & Sons";

/** A print of today on a new spool of the maker; with no price its cost is unknown. */
function use(manufacturer: string, unitPrice: number | null): void {
  const profileId = createProfile(profile({ manufacturer, sku: `MS-${manufacturer}` }));
  const r = createPurchase({
    purchasedAt: todayIso(),
    seller: null,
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
    items: [{ profileId, variant: null, quantity: 1, unitPrice, shippingShare: 0, discountShare: 0 }],
  });
  addSpoolEvent(r.spoolIds[0], { ...noEv, type: "print_use", at: todayIso(), usedG: "10", note: "Part", printFailed: false } as never);
}

beforeAll(() => {
  use(AMP, 5000);
  use("Unpriced Co", null);
});

const page = (sp: Record<string, string> = {}) => renderPage(CostsPage({ searchParams: Promise.resolve(sp) }));

function section(html: string): string {
  const from = html.indexOf('id="costs-maker"');
  if (from < 0) throw new Error("no maker section");
  return html.slice(from, html.indexOf('id="costs-color"'));
}

const unescape = (s: string) => s.replace(/&amp;/g, "&");
/** The body rows of the maker table: the cell texts, and the link of the first cell. */
function lines(html: string): { cells: string[]; href: string }[] {
  const body = /<tbody[^>]*>([\s\S]*?)<\/tbody>/.exec(section(html));
  if (!body) throw new Error("no maker table");
  return [...body[1].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((tr) => ({
    cells: [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((td) => unescape(td[1].replace(/<[^>]*>/g, ""))),
    href: unescape(/href="([^"]*)"/.exec(tr[1])?.[1] ?? ""),
  }));
}

describe("the maker section of the Costs page", () => {
  it("stands between the material and the colour sections", async () => {
    const html = await page();
    const at = ["costs-material", "costs-maker", "costs-color"].map((id) => html.indexOf(`id="${id}"`));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it("lists every maker, shows a dash for an unknown cost and share, and has no material dot", async () => {
    const html = await page();
    const [known, unknown] = lines(html);
    expect(known.cells[0]).toBe(AMP);
    expect(known.cells[6]).toBe("100 %");
    expect(unknown.cells[0]).toBe("Unpriced Co");
    expect([unknown.cells[2], unknown.cells[3], unknown.cells[6]]).toEqual(["—", "—", "—"]);
    expect(section(html)).not.toContain("rounded-full");
  });

  it("links a maker to this page filtered to it, with the other filters and the metric kept", async () => {
    const sp = { period: "3", material: "PLA", outcome: "ok", metric: "g" };
    const [first] = lines(await page(sp));
    const url = new URL(first.href, "http://localhost");
    expect(url.pathname).toBe("/costs");
    expect(parseParams(Object.fromEntries(url.searchParams))).toEqual(parseParams({ ...sp, maker: AMP }));
    // and the address it leads to shows that maker alone
    expect(lines(await page(Object.fromEntries(url.searchParams))).map((l) => l.cells[0])).toEqual([AMP]);
  });

  it("shows the lines that costs_summary answers", async () => {
    const r = await execute(getCapability("costs_summary")!, {}, { source: "rest", actor: "agent-a" });
    if (!r.ok) throw new Error(`costs_summary refused: ${JSON.stringify(r.error)}`);
    const items = (r.value as { byMaker: { items: { maker: string; printCount: number; costAmount: number | null }[] } }).byMaker.items;
    const shown = lines(await page());
    expect(shown.map((l) => [l.cells[0], l.cells[4]])).toEqual(items.map((i) => [i.maker, String(i.printCount)]));
    expect(shown.map((l) => l.cells[2] === "—")).toEqual(items.map((i) => i.costAmount === null));
  });
});
