// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactElement } from "react";
import { FilamentSpools } from "@/components/filament-page/spools";
import { I18nProvider } from "@/i18n/client";
import { tFor, type Locale } from "@/i18n/core";
import { makeFormat } from "@/lib/format";
import type { ProfileFull } from "@/server/profiles";
import { renderPage } from "./render-page";

// Two spools of one filament, each moved once: each spool's card shows its own move and not the other's. The filter that picks the
// moves of a card is the spool's id; without it every card would list every move of the filament.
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

// Only the fields the card reads; the rest is what a stored spool row carries, set to empty values.
const spool = (id: number, code: string) =>
  ({
    id,
    code,
    profileId: 1,
    purchaseItemId: null,
    status: "sealed",
    initialWeightG: 1000,
    remainingG: 1000,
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
  }) as unknown as ProfileFull["spools"][number];

const move = (id: number, spoolId: number, fromPath: string, toPath: string) =>
  ({
    id,
    spoolId,
    at: "2026-02-25T10:00:00.000Z",
    fromPath,
    toPath,
    reason: "move",
    source: "web",
    actor: null,
  }) as unknown as ProfileFull["moves"][number];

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

/** The elements whose own text is exactly `text`. */
function byText(root: HTMLElement, text: string): Element[] {
  return Array.from(root.querySelectorAll("*")).filter((el) => el.children.length === 0 && el.textContent === text);
}

/** The card (list item) of the spool with the given code. */
function cardOf(root: HTMLElement, code: string): Element | null {
  return byText(root, code)[0]?.closest("li") ?? null;
}

describe("filament page: the place history of each spool", () => {
  it("a card lists the moves of its own spool only, when two spools of one filament have moves", async () => {
    const dom = await toDom(
      <FilamentSpools
        spools={[spool(1, "S-1"), spool(2, "S-2")]}
        events={[]}
        moves={[move(10, 1, "Shelf A", "Shelf B"), move(11, 2, "Shelf C", "Shelf D")]}
        items={[]}
        purchases={[]}
        allItems={[]}
        profileId={1}
        netWeightG={1000}
        drying={{ tempC: null, hours: null }}
        bags={new Map()}
        advice={new Map()}
        places={[]}
        hidden={null}
        t={tFor("en")}
        fm={makeFormat("en")}
      />,
      "en",
    );

    const first = cardOf(dom, "S-1");
    const second = cardOf(dom, "S-2");
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();

    expect(byText(first as HTMLElement, "Shelf A → Shelf B")).toHaveLength(1);
    expect(byText(first as HTMLElement, "Shelf C → Shelf D")).toHaveLength(0);

    expect(byText(second as HTMLElement, "Shelf C → Shelf D")).toHaveLength(1);
    expect(byText(second as HTMLElement, "Shelf A → Shelf B")).toHaveLength(0);
  });
});
