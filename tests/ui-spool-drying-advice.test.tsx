// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { SpoolSelectionProvider } from "@/components/catalog-page/spool-selection";
import { SpoolsTable, type SpoolRow } from "@/components/catalog-page/spools-table";
import { DryingBadge } from "@/components/drying-badge";
import { FilamentSpools } from "@/components/filament-page/spools";
import { UsedForm } from "@/components/used-form";
import { I18nProvider } from "@/i18n/client";
import { tFor, type Locale } from "@/i18n/core";
import { DEFAULT_DRYING_THRESHOLDS } from "@/lib/drying";
import { dryingAdvice, dryingAdviceMap, type DryingAdvice } from "@/lib/drying-advice";
import { makeFormat } from "@/lib/format";
import type { CatalogRow } from "@/server/catalog";
import type { ProfileFull } from "@/server/profiles";
import { renderPage } from "./render-page";

// The drying advice of a spool, as the catalog's spool table, the filament page's spool list and the used form show it. The
// advice is computed the way the pages compute it (dryingAdviceMap over the profile's spools), with a fixed clock.
const actions = vi.hoisted(() => {
  const noop = vi.fn(async () => ({ errors: [] }));
  return {
    addSpoolAction: noop,
    updateSpoolAction: noop,
    addSpoolEventAction: noop,
    deleteSpoolAction: noop,
    previewSpoolEventChangeAction: noop,
    applySpoolEventChangeAction: noop,
  };
});
vi.mock("@/app/actions", () => actions);
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));

// Fixed clock: 2026-12-10 at noon, so the dates below are whole days apart.
const NOW = new Date(2026, 11, 10, 12, 0);
const PLA = {
  id: 1,
  productName: "Alpha",
  colorName: "Red",
  manufacturer: "Acme",
  colorHex: null,
  materialFamily: "PLA",
  materialNameRaw: null,
};
const PP = { ...PLA, id: 2, productName: "Beta", materialFamily: "PP" };

type Spool = {
  id: number;
  code: string;
  profileId: number;
  status: string;
  openedAt: string | null;
  lastDriedAt: string | null;
};

// The fields the components read; the rest is empty.
const spool = (over: Spool) =>
  ({
    purchaseItemId: null,
    initialWeightG: 1000,
    remainingG: 800,
    remainingOrigin: "measured",
    stockG: 800,
    stockBasis: "measured",
    receivedAt: null,
    lastMeasuredAt: null,
    location: null,
    storageMethod: null,
    moistureState: null,
    notes: null,
    isDemo: false,
    lastDryTempC: null,
    lastDryHours: null,
    purchasedAt: null,
    seller: null,
    cost: null,
    ...over,
  }) as unknown as CatalogRow["spools"][number];

let host: HTMLElement | null = null;

async function toDom(node: ReactElement, locale: Locale): Promise<HTMLElement> {
  const html = await renderPage(<I18nProvider locale={locale}>{node}</I18nProvider>);
  host = document.createElement("div");
  host.innerHTML = html;
  return host;
}

afterEach(() => {
  host = null;
});

/** The advice map the pages build for a list of spool rows (the same call, one profile at a time). */
function adviceFor(rows: SpoolRow[]): Map<number, DryingAdvice> {
  const map = new Map<number, DryingAdvice>();
  for (const r of rows) {
    for (const [id, a] of dryingAdviceMap(r.p, [r.s], DEFAULT_DRYING_THRESHOLDS, NOW)) map.set(id, a);
  }
  return map;
}

const OPENED_31_DAYS_AGO = "2026-11-09";
// The used form is an async server component: its text comes from the server locale (Hungarian by default in the test), not from
// the I18nProvider, so the notice is checked in Hungarian here. The badge is rendered with the locale it is given.
const NOTICE_31 = "Az utolsó szárítás vagy bontás óta 31 nap telt el: szárítás javasolt.";
const OPENED_5_DAYS_AGO = "2026-12-05";

describe("the badge", () => {
  const fm = makeFormat("en");

  it("reads 'Drying advised (N days)' and explains the level, the threshold and the date in the tooltip (en)", async () => {
    const advice = dryingAdvice({
      spool: { status: "open", openedAt: OPENED_31_DAYS_AGO, lastDriedAt: null },
      profile: { materialFamily: "PLA" },
      thresholds: DEFAULT_DRYING_THRESHOLDS,
      now: NOW,
    });
    const dom = await toDom(<DryingBadge advice={advice} t={tFor("en")} fm={fm} />, "en");
    const badge = dom.querySelector<HTMLElement>(".badge");
    expect(badge?.textContent).toBe("Drying advised (31 days)");
    expect(badge?.getAttribute("title")).toBe(
      `Low moisture sensitivity: drying advised after 30 days. Counted from opening: ${fm.date(OPENED_31_DAYS_AGO)}.`,
    );
  });

  it("uses the Hungarian text, and says the age counts from the last drying when there is one (hu)", async () => {
    const advice = dryingAdvice({
      spool: { status: "open", openedAt: "2026-10-01", lastDriedAt: "2026-11-20" },
      profile: { materialFamily: "PETG" },
      thresholds: DEFAULT_DRYING_THRESHOLDS,
      now: NOW,
    });
    const hu = makeFormat("hu");
    const dom = await toDom(<DryingBadge advice={advice} t={tFor("hu")} fm={hu} />, "hu");
    const badge = dom.querySelector<HTMLElement>(".badge");
    expect(badge?.textContent).toBe("Szárítás javasolt (20 nap)");
    expect(badge?.getAttribute("title")).toBe(
      `Közepes nedvességérzékenység: szárítás javasolt 7 nap után. Az utolsó szárítástól számolva: ${hu.date("2026-11-20")}`,
    );
  });

  it("renders nothing when there is no advice", async () => {
    const dom = await toDom(<DryingBadge advice={null} t={tFor("en")} fm={fm} />, "en");
    expect(dom.querySelector(".badge")).toBeNull();
    expect(dom.textContent).toBe("");
  });
});

describe("catalog: the spool table", () => {
  const rows: SpoolRow[] = [
    {
      s: spool({ id: 1, code: "A-1", profileId: 1, status: "open", openedAt: OPENED_31_DAYS_AGO, lastDriedAt: null }),
      p: PLA as unknown as CatalogRow["profile"],
    },
    {
      s: spool({ id: 2, code: "A-2", profileId: 1, status: "open", openedAt: OPENED_5_DAYS_AGO, lastDriedAt: null }),
      p: PLA as unknown as CatalogRow["profile"],
    },
    {
      s: spool({ id: 3, code: "A-3", profileId: 1, status: "sealed", openedAt: null, lastDriedAt: null }),
      p: PLA as unknown as CatalogRow["profile"],
    },
    {
      s: spool({ id: 4, code: "B-1", profileId: 2, status: "open", openedAt: OPENED_31_DAYS_AGO, lastDriedAt: null }),
      p: PP as unknown as CatalogRow["profile"],
    },
  ];

  it("shows the badge only on the spool that is advised, in the row of that spool", async () => {
    const dom = await toDom(
      <SpoolSelectionProvider>
        <SpoolsTable spoolRows={rows} returnTo="/catalog" advice={adviceFor(rows)} t={tFor("en")} fm={makeFormat("en")} />
      </SpoolSelectionProvider>,
      "en",
    );
    const trs = Array.from(dom.querySelectorAll("tbody tr"));
    const badgeIn = (code: string) => trs.find((tr) => tr.textContent?.includes(code))?.querySelector(".badge-warn")?.textContent;
    expect(badgeIn("A-1")).toBe("Drying advised (31 days)");
    expect(badgeIn("A-2")).toBeUndefined();
    expect(badgeIn("A-3")).toBeUndefined();
    // a material with no drying level never gets a badge, even for a spool open for ages
    expect(badgeIn("B-1")).toBeUndefined();
  });

  it("passes the notice to the use form of the advised spool only", async () => {
    const dom = await toDom(
      <SpoolSelectionProvider>
        <SpoolsTable spoolRows={rows} returnTo="/catalog" advice={adviceFor(rows)} t={tFor("en")} fm={makeFormat("en")} />
      </SpoolSelectionProvider>,
      "en",
    );
    const notice = NOTICE_31;
    const trs = Array.from(dom.querySelectorAll("tbody tr"));
    const rowOf = (code: string) => trs.find((tr) => tr.textContent?.includes(code));
    expect(rowOf("A-1")?.textContent).toContain(notice);
    expect(rowOf("A-2")?.textContent).not.toContain(NOTICE_31);
  });
});

describe("filament page: the spool list", () => {
  const fm = makeFormat("en");
  const list = [
    spool({ id: 1, code: "S-1", profileId: 1, status: "open", openedAt: OPENED_31_DAYS_AGO, lastDriedAt: null }),
    spool({ id: 2, code: "S-2", profileId: 1, status: "open", openedAt: OPENED_5_DAYS_AGO, lastDriedAt: null }),
  ] as unknown as ProfileFull["spools"];

  it("shows the badge on the advised spool only", async () => {
    const advice = dryingAdviceMap(PLA, list, DEFAULT_DRYING_THRESHOLDS, NOW);
    const dom = await toDom(
      <FilamentSpools
        spools={list}
        events={[]}
        moves={[]}
        items={[]}
        purchases={[]}
        allItems={[]}
        profileId={1}
        netWeightG={1000}
        drying={{ tempC: null, hours: null }}
        advice={advice}
        places={[]}
        bags={new Map()}
        hidden={null}
        t={tFor("en")}
        fm={fm}
      />,
      "en",
    );
    const items = Array.from(dom.querySelectorAll("ul > li"));
    expect(items.find((li) => li.textContent?.includes("S-1"))?.querySelector(".badge-warn")?.textContent).toBe("Drying advised (31 days)");
    expect(items.find((li) => li.textContent?.includes("S-2"))?.querySelector(".badge-warn")).toBeNull();
    expect(items.find((li) => li.textContent?.includes("S-1"))?.textContent).toContain(NOTICE_31);
    expect(items.find((li) => li.textContent?.includes("S-2"))?.textContent).not.toContain(NOTICE_31);
  });
});

describe("the used form notice", () => {
  it("shows the notice above the submit button when drying is advised", async () => {
    const dom = await toDom(<UsedForm spoolId={1} profileId={1} code="S-1" drying={{ days: 31 }} />, "en");
    const form = dom.querySelector("form");
    expect(form?.textContent).toContain(NOTICE_31);
    // the notice is a paragraph, not a field: the form keeps its required fields (the amount and the print's name) and an enabled button
    expect(form?.querySelectorAll("[required]").length).toBe(2);
    expect(form?.querySelector("button")?.hasAttribute("disabled")).toBe(false);
  });

  it("shows no notice when drying is not advised", async () => {
    const dom = await toDom(<UsedForm spoolId={1} profileId={1} code="S-1" drying={null} />, "en");
    expect(dom.querySelector("form")?.textContent).not.toContain(NOTICE_31);
  });

  it("still submits with the notice: the form keeps the same fields and posts as before", async () => {
    const plain = await toDom(<UsedForm spoolId={1} profileId={1} code="S-1" drying={null} />, "en");
    const advised = await toDom(<UsedForm spoolId={1} profileId={1} code="S-1" drying={{ days: 31 }} />, "en");
    const names = (d: HTMLElement) =>
      Array.from(d.querySelectorAll("form input, form select, form textarea")).map((el) => el.getAttribute("name"));
    expect(names(advised)).toEqual(names(plain));
    expect(advised.querySelector("form")?.getAttribute("action")).toBe(plain.querySelector("form")?.getAttribute("action"));
  });
});
