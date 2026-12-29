// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { SpoolSelectionProvider } from "@/components/catalog-page/spool-selection";
import { SpoolsTable, type SpoolRow } from "@/components/catalog-page/spools-table";
import { FilamentSpools } from "@/components/filament-page/spools";
import { I18nProvider } from "@/i18n/client";
import { tFor, type Locale } from "@/i18n/core";
import { makeFormat } from "@/lib/format";
import type { CatalogRow } from "@/server/catalog";
import type { ProfileFull } from "@/server/profiles";
import { renderPage } from "./render-page";

// The last drying of a spool on the filament page and in the catalog's spool table, and the prefill of the dry inputs of the
// event form from the profile's own drying. The stored last drying is read as it is: the date always, the temperature and the
// hours only when they are stored, and nothing at all when the spool has no last drying.
//
// The spool components are async server components (the status and swatch helpers), so they are rendered to markup with the
// same prerender the golden pins use, and the markup is read back into a detached DOM node.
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

type Drying = { lastDriedAt: string | null; lastDryTempC: number | null; lastDryHours: number | null };

// Only the fields the components read; the rest is what a stored spool row carries, set to empty values.
const spool = (over: Partial<Drying> & { id: number; code: string; status?: string }) =>
  ({
    profileId: 1,
    purchaseItemId: null,
    status: "empty",
    initialWeightG: 1000,
    remainingG: 0,
    remainingOrigin: "measured",
    receivedAt: null,
    openedAt: null,
    lastMeasuredAt: null,
    location: null,
    storageMethod: null,
    moistureState: null,
    notes: null,
    isDemo: false,
    lastDriedAt: null,
    lastDryTempC: null,
    lastDryHours: null,
    ...over,
  }) as unknown as ProfileFull["spools"][number];

const full = { lastDriedAt: "2026-02-25", lastDryTempC: 55, lastDryHours: 4 };
const dateOnly = { lastDriedAt: "2026-02-25", lastDryTempC: null, lastDryHours: null };
const none = { lastDriedAt: null, lastDryTempC: null, lastDryHours: null };

let host: HTMLElement | null = null;

/** Renders the element to markup inside the i18n provider and returns the markup as a detached DOM node. */
async function toDom(node: ReactElement, locale: Locale): Promise<HTMLElement> {
  const html = await renderPage(<I18nProvider locale={locale}>{node}</I18nProvider>);
  host = document.createElement("div");
  host.innerHTML = html;
  return host;
}

afterEach(() => {
  host = null;
});

async function renderSpools(
  spools: ProfileFull["spools"],
  locale: Locale,
  drying: { tempC: number | null; hours: number | null } = { tempC: null, hours: null },
) {
  const dom = await toDom(
    <FilamentSpools
      spools={spools}
      events={[]}
      moves={[]}
      items={[]}
      purchases={[]}
      allItems={[]}
      profileId={1}
      netWeightG={1000}
      drying={drying}
      advice={new Map()}
      places={[]}
      bags={new Map()}
      hidden={null}
      t={tFor(locale)}
      fm={makeFormat(locale)}
    />,
    locale,
  );
  return { dom, fm: makeFormat(locale) };
}

/** The elements whose own text is exactly `text`. */
function byText(root: HTMLElement, text: string): Element[] {
  return Array.from(root.querySelectorAll("*")).filter((el) => el.children.length === 0 && el.textContent === text);
}

/** The card (list item) of the spool with the given code. */
function cardOf(root: HTMLElement, code: string): Element | null {
  return byText(root, code)[0]?.closest("li") ?? null;
}

describe("filament page: the last drying of a spool", () => {
  it("prints the date, the temperature and the hours of the last drying (en)", async () => {
    const { dom, fm } = await renderSpools([spool({ id: 1, code: "S-1", ...full })], "en");
    expect(byText(dom, "Last drying")).toHaveLength(1);
    expect(byText(dom, `${fm.date("2026-02-25")} · 55 °C · 4 h`)).toHaveLength(1);
  });

  it("prints only the date when no temperature and no hours are stored (hu)", async () => {
    const { dom, fm } = await renderSpools([spool({ id: 1, code: "S-1", ...dateOnly })], "hu");
    expect(byText(dom, "Utolsó szárítás")).toHaveLength(1);
    // the value sits in the <dd> after the label: the date and nothing else (the event form has its own "°C" input label)
    expect(byText(dom, "Utolsó szárítás")[0]?.nextElementSibling?.textContent).toBe(fm.date("2026-02-25"));
  });

  it("prints nothing for a spool without a last drying (no label, no placeholder)", async () => {
    const { dom } = await renderSpools([spool({ id: 1, code: "S-1", ...none })], "en");
    expect(dom.textContent).not.toContain("Last drying");
  });

  it("shows the last drying only in the card of the spool that has one", async () => {
    const { dom } = await renderSpools([spool({ id: 1, code: "S-1", ...full }), spool({ id: 2, code: "S-2", ...none })], "en");
    expect(byText(dom, "Last drying")).toHaveLength(1);
    expect(cardOf(dom, "S-1")?.textContent).toContain("Last drying");
    expect(cardOf(dom, "S-2")?.textContent).not.toContain("Last drying");
  });

  it("prefills the dry inputs of the event form from the profile's drying", async () => {
    const { dom } = await renderSpools([spool({ id: 1, code: "S-1", ...none }), spool({ id: 2, code: "S-2", ...none })], "en", {
      tempC: 65,
      hours: 4,
    });
    const temps = Array.from(dom.querySelectorAll<HTMLInputElement>('input[name="dryTempC"]'));
    const hours = Array.from(dom.querySelectorAll<HTMLInputElement>('input[name="dryHours"]'));
    expect(temps.map((i) => i.value)).toEqual(["65", "65"]);
    expect(hours.map((i) => i.value)).toEqual(["4", "4"]);
  });

  it("leaves the dry inputs empty when the profile has no drying", async () => {
    const { dom } = await renderSpools([spool({ id: 1, code: "S-1", ...none })], "en");
    expect(dom.querySelector<HTMLInputElement>('input[name="dryTempC"]')?.value).toBe("");
    expect(dom.querySelector<HTMLInputElement>('input[name="dryHours"]')?.value).toBe("");
  });
});

describe("catalog: the last drying under the status of a spool", () => {
  const row = (s: Partial<Drying> & { id: number; code: string }): SpoolRow => ({
    s: spool({ status: "empty", ...s }) as unknown as CatalogRow["spools"][number],
    p: { id: 1, productName: "Alpha", colorName: "Red", manufacturer: "Acme", colorHex: null } as unknown as CatalogRow["profile"],
  });

  it("prints the last drying with its label under the status (en)", async () => {
    const fm = makeFormat("en");
    const dom = await toDom(
      <SpoolSelectionProvider>
        <SpoolsTable spoolRows={[row({ id: 1, code: "S-1", ...full })]} returnTo="/catalog" advice={new Map()} t={tFor("en")} fm={fm} />
      </SpoolSelectionProvider>,
      "en",
    );
    expect(byText(dom, `Last drying: ${fm.date("2026-02-25")} · 55 °C · 4 h`)).toHaveLength(1);
  });

  it("prints only the date when the temperature and the hours are not stored (hu)", async () => {
    const fm = makeFormat("hu");
    const dom = await toDom(
      <SpoolSelectionProvider>
        <SpoolsTable spoolRows={[row({ id: 1, code: "S-1", ...dateOnly })]} returnTo="/catalog" advice={new Map()} t={tFor("hu")} fm={fm} />
      </SpoolSelectionProvider>,
      "hu",
    );
    expect(byText(dom, `Utolsó szárítás: ${fm.date("2026-02-25")}`)).toHaveLength(1);
  });

  it("prints nothing for a spool without a last drying", async () => {
    const fm = makeFormat("en");
    const dom = await toDom(
      <SpoolSelectionProvider>
        <SpoolsTable spoolRows={[row({ id: 1, code: "S-1", ...none })]} returnTo="/catalog" advice={new Map()} t={tFor("en")} fm={fm} />
      </SpoolSelectionProvider>,
      "en",
    );
    expect(dom.textContent).not.toContain("Last drying");
  });
});
