import { beforeAll, describe, expect, it, vi } from "vitest";
import CostsPage from "@/app/costs/page";
import { execute, getCapability } from "@/server/capabilities";
import { setSetting } from "@/server/settings";
import { createProfile } from "@/server/profiles";
import { addSpoolEvent, createPurchase } from "@/server/stock";
import { FAIL_REASONS, failReasonKey } from "@/server/stock/print-waste";
import { LOCALES, makeT } from "@/i18n/core";
import { todayIso } from "@/lib/format";
import { profile } from "./helpers";
import { renderPage } from "./render-page";
import { routerStub } from "./next-stubs";

// The waste section of the Costs page, on the whole page: the two tiles, the reason table, the line of the successful prints,
// the waste column of the monthly table, and that the figures are the capability's.

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/costs",
  useRouter: () => routerStub(),
  useSearchParams: () => new URLSearchParams(),
}));

const noEv = { remainingG: null, usedG: null, isEstimate: false, dryTempC: null, dryHours: null, newStatus: null, note: null };

/** One 1000 g spool at 10 HUF per gram, or with no price. */
function spool(sku: string, unitPrice: number | null): number {
  const profileId = createProfile(profile({ sku }));
  return createPurchase({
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
  }).spoolIds[0];
}

function use(spoolId: number, usedG: number, over: Record<string, unknown> = {}): void {
  addSpoolEvent(spoolId, { ...noEv, type: "print_use", at: todayIso(), usedG: String(usedG), note: "Part", ...over } as never);
}

// 100 g with 20 g wasted (200 HUF), 50 g failed on a clog (500 HUF), 30 g failed with no reason and no price
beforeAll(() => {
  setSetting("language", "en");
  const priced = spool("WS-1", 10000);
  use(priced, 100, { printWasteG: "20" });
  use(priced, 50, { printFailed: true, printFailReason: "clog" });
  use(spool("WS-2", null), 30, { printFailed: true });
});

const page = (sp: Record<string, string> = {}) => renderPage(CostsPage({ searchParams: Promise.resolve(sp) }));

function section(html: string): string {
  const from = html.indexOf('id="costs-waste"');
  if (from < 0) throw new Error("no waste section");
  return html.slice(from, html.indexOf("</section>", from));
}

const text = (s: string) => s.replace(/<[^>]*>/g, "").trim();
const rowsOf = (html: string) =>
  [...(/<tbody[^>]*>([\s\S]*?)<\/tbody>/.exec(html)?.[1] ?? "").matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((tr) =>
    [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((td) => text(td[1])),
  );
const tile = (html: string, label: string) => {
  const found = new RegExp(`${label}</dt><dd[^>]*>(.*?)</dd>(?:<p[^>]*>(.*?)</p>)?`).exec(html);
  if (!found) throw new Error(`no tile ${label}`);
  return [found[1], found[2] ?? null];
};

describe("the waste section of the Costs page", () => {
  it("gives the grams and the cost, with the share and the unknown prints as the hint", async () => {
    const s = section(await page());
    expect(tile(s, "Waste, grams")[0]).toBe("100 g");
    const [cost, hint] = tile(s, "Waste, cost");
    expect(cost).toMatch(/^HUF\s700$/);
    expect(hint).toBe("47 % of the total · 1 print with an unknown cost");
  });

  it("lists the failed prints by reason, the one with no reason last", async () => {
    const rows = rowsOf(section(await page()));
    expect(rows).toEqual([
      ["Clog or under-extrusion", "1", "50 g", expect.stringMatching(/^HUF\s500$/), "0"],
      ["Not given", "1", "30 g", "—", "1"],
    ]);
  });

  it("gives the waste of the successful prints on its own line", async () => {
    expect(text(section(await page()))).toMatch(/Waste of the successful prints: 20 g, cost HUF\s200\./);
  });

  it("follows the filters: only the successful prints have no reason table, only the failed ones no successful line", async () => {
    const ok = section(await page({ outcome: "ok" }));
    expect(ok).not.toContain("<table");
    expect(tile(ok, "Waste, grams")[0]).toBe("20 g");
    const failed = section(await page({ outcome: "failed" }));
    expect(failed).not.toContain("Waste of the successful prints");
    expect(tile(failed, "Waste, grams")[0]).toBe("80 g");
  });

  it("puts the waste of the month in the monthly table, with its cost only where there is waste", async () => {
    const html = await page();
    const monthly = html.slice(html.indexOf('id="costs-monthly"'), html.indexOf('id="costs-material"'));
    expect(monthly).toContain("Of which waste");
    const rows = rowsOf(monthly);
    expect(rows.at(-1)?.[3]).toMatch(/^100 gHUF\s700$/);
    expect(rows[0][3]).toBe("0 g");
  });

  it("shows the figures that costs_summary answers", async () => {
    const r = await execute(getCapability("costs_summary")!, {}, { source: "rest", actor: "agent-a" });
    if (!r.ok) throw new Error(`costs_summary refused: ${JSON.stringify(r.error)}`);
    const v = r.value as { summary: { waste: { grams: number } }; byReason: { grams: number }[] };
    const s = section(await page());
    expect(tile(s, "Waste, grams")[0]).toBe(`${v.summary.waste.grams} g`);
    expect(rowsOf(s).map((row) => row[2])).toEqual(v.byReason.map((line) => `${line.grams} g`));
  });
});

describe("the reason labels", () => {
  it.each(LOCALES)("every reason and the missing one has a label in %s", (locale) => {
    const t = makeT(locale);
    for (const key of [...FAIL_REASONS.map(failReasonKey), "prints.reason.none"]) {
      expect(t(key as never)).not.toBe(key);
    }
  });
});
