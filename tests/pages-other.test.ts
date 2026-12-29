import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import ComparePage from "@/app/compare/page";
import DataPage from "@/app/data/page";
import EquipmentPage from "@/app/equipment/page";
import PurchasesPage from "@/app/purchases/page";
import NewPurchasePage from "@/app/purchases/new/page";
import TuttirialPage from "@/app/tuttirial/page";
import { getDb, schema } from "@/db/client";
import { tFor } from "@/i18n/core";
import { loadDemo } from "@/server/demo";
import { setSetting } from "@/server/settings";
import { renderPage } from "./render-page";
import { routerStub } from "./next-stubs";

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

const t = tFor("en");
const idOf = (productName: string): number => {
  const row = getDb()
    .select({ id: schema.materialProfiles.id })
    .from(schema.materialProfiles)
    .where(eq(schema.materialProfiles.productName, productName))
    .get();
  if (!row) throw new Error(`no demo profile ${productName}`);
  return row.id;
};

beforeAll(() => {
  setSetting("language", "en");
  loadDemo();
});

describe("the compare page", () => {
  // The picker lists every catalog filament; a compared filament is a column header linking to its page.
  const column = (id: number) => `href="/filaments/${id}"`;

  it("with two selected filaments, each one is a column", async () => {
    const pla = idOf("DEMO PLA Basic");
    const petg = idOf("DEMO PETG");
    const html = await renderPage(ComparePage({ searchParams: Promise.resolve({ ids: `${pla},${petg}` }) }));
    expect(html).toContain(column(pla));
    expect(html).toContain(column(petg));
    expect(html).not.toContain(column(idOf("DEMO TPU 95A")));
  });

  it("ignores ids that are not numbers, not integers or not in the catalog, and keeps each id once", async () => {
    const asa = idOf("DEMO ASA");
    const html = await renderPage(ComparePage({ searchParams: Promise.resolve({ ids: `abc,1.5,999999,${asa},${asa}` }) }));
    expect(html).toContain(column(asa));
    expect(html.split(column(asa)).length - 1).toBe(1);
    expect(html).not.toContain(column(idOf("DEMO PETG")));
  });

  it("without a selection there is no column", async () => {
    const html = await renderPage(ComparePage({ searchParams: Promise.resolve({}) }));
    expect(html).not.toContain(column(idOf("DEMO PLA Basic")));
    expect(html).toContain(t("compare.title"));
  });
});

describe("the data page", () => {
  it("shows the title and the audit trail of the demo load", async () => {
    const html = await renderPage(DataPage({ searchParams: Promise.resolve({}) }));
    expect(html).toContain(t("nav.data"));
    expect(html).toContain("DEMO seed");
  });

  it("a success message in the query is shown as a status, an error as an alert", async () => {
    const ok = await renderPage(DataPage({ searchParams: Promise.resolve({ ok: "Backup written" }) }));
    expect(ok).toContain('role="status"');
    expect(ok).toContain("Backup written");
    const err = await renderPage(DataPage({ searchParams: Promise.resolve({ err: "Restore refused" }) }));
    expect(err).toContain('role="alert"');
    expect(err).toContain("Restore refused");
  });
});

describe("the purchases pages", () => {
  it("the list shows the purchase links and the new-purchase entry", async () => {
    const html = await renderPage(PurchasesPage({ searchParams: Promise.resolve({}) }));
    expect(html).toContain(t("nav.newPurchase"));
    expect(html).toContain('href="/purchases/new"');
  });

  it("the list shows a success message from the query", async () => {
    const html = await renderPage(PurchasesPage({ searchParams: Promise.resolve({ ok: "Purchase deleted" }) }));
    expect(html).toContain('role="status"');
    expect(html).toContain("Purchase deleted");
  });

  it("the new-purchase form offers every catalog profile, labelled with manufacturer, name, colour and SKU", async () => {
    const html = await renderPage(await NewPurchasePage());
    expect(html).toContain("DEMO PLA Basic");
    expect(html).toContain("DEMO Polymers");
    expect(html).toContain(" · ");
  });
});

describe("the equipment page", () => {
  it("shows the equipment title and the reason for the section", async () => {
    const html = await renderPage(await EquipmentPage({ searchParams: Promise.resolve({}) }));
    expect(html).toContain(t("nav.equipment"));
    expect(html).toContain(t("equipment.why.title"));
  });
});

describe("the tutorial page", () => {
  it("renders the tutorial view and keeps the search text from the query", async () => {
    const html = await renderPage(await TuttirialPage({ searchParams: Promise.resolve({ q: "PETG" }) }));
    expect(html).toContain(t("nav.tuttirial"));
    expect(html).toContain('value="PETG"');
  });

  it("cuts the search text to 80 characters", async () => {
    const long = "x".repeat(120);
    const html = await renderPage(await TuttirialPage({ searchParams: Promise.resolve({ q: long }) }));
    expect(html).toContain(`value="${"x".repeat(80)}"`);
    expect(html).not.toContain("x".repeat(81));
  });
});
