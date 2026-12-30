// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import SpoolScanPage from "@/app/s/[code]/page";
import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import * as schema from "@/db/schema";
import { listLocations } from "@/server/locations";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { addSpool } from "@/server/stock";
import { moveSpools } from "@/server/stock/spool-move";
import { freshDb, place, removeDbs } from "./locations-helpers";
import { noSpool } from "./capabilities-helpers";
import { profile } from "./helpers";
import { renderLocalized } from "./ui-helpers";

// The page of one scanned spool, read from the real database: the drying form is off only on the page that answers a drying,
// and the moves of the card are offered where the card offers them.

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));
// the decorations of the page are not under test: plain stand-ins, so the page renders in jsdom
vi.mock("@/components/ui", () => ({
  DemoBadge: () => null,
  Flash: ({ ok, err }: { ok?: string; err?: string }) => (ok || err ? <p role="status">{ok ?? err}</p> : null),
  StatusBadge: () => null,
  StockValue: () => null,
  Swatch: () => null,
}));

beforeEach(() => {
  freshDb();
  setSetting("language", "en");
});
afterAll(removeDbs);

/** The page as the browser gets it: `ok` is the flash the page was sent back with, if any. */
async function open(code: string, ok?: string) {
  const el = await SpoolScanPage({
    params: Promise.resolve({ code }),
    searchParams: Promise.resolve(ok === undefined ? {} : { ok }),
  });
  return renderLocalized(el, "en");
}

/** The button with this name; it must be there. */
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
/** No button with this name. */
const noButton = (name: RegExp | string) => expect(screen.queryByRole("button", { name })).toBeNull();

describe("the scanned spool page follows the phone design", () => {
  it("names the filament in the title, links back to the place it stands in, puts the move back first and the drying last, all full width", async () => {
    place("Shelf", null, "shelf");
    const printer = place("Printer", null, "printer");
    const unit = place("Unit", printer, "ams");
    const slot = place("1", unit, "slot");
    place("Bag 0001", null, "vacbag");
    const pid = createProfile(profile({ productName: "Test PLA" }));
    const spool = addSpool(pid, { ...noSpool, status: "sealed", location: "Bag 0001" });
    moveSpools({ moves: [{ spoolCode: spool.code, toLocationId: slot }] });

    await open(spool.code);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Test PLA · Black");
    const slotCode = listLocations().find((l) => l.id === slot)!.code;
    expect(screen.getByRole("link", { name: "‹ 1" }).getAttribute("href")).toBe(`/l/${slotCode}`);

    const putBack = button("Put it back here: Bag 0001");
    const moveBtn = button("Move it elsewhere");
    const drying = document.querySelector("details")!;
    expect(putBack.compareDocumentPosition(moveBtn) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(moveBtn.compareDocumentPosition(drying) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(putBack.className).toContain("w-full");
    expect(moveBtn.className).toContain("w-full");
    // the main move of the page is the one highlighted: the way back to the place, and no other move
    expect(putBack.className).toContain("btn-primary");
    expect(moveBtn.className).not.toContain("btn-primary");
    // the submit of the drying form is its own button, and the moves are the rest of the page
    expect(screen.getAllByRole("button").filter((b) => !b.closest("details") && b.className.includes("btn-primary"))).toEqual([putBack]);
    const summary = drying.querySelector("summary")!;
    expect(summary.className).toContain("w-full");
    expect(summary.className).not.toContain("btn-primary");
  });
});

describe("the drying form of a scanned spool is off only after its own drying", () => {
  it("stays on after another move answers the page, and is off after a recorded drying", async () => {
    place("Shelf", null, "shelf");
    const pid = createProfile(profile());
    const spool = addSpool(pid, { ...noSpool, status: "sealed", location: "Shelf" });

    const first = await open(spool.code, "Moved: 1 spool");
    expect(button("Record").disabled).toBe(false);
    first.unmount();

    await open(spool.code, "Event recorded");
    expect(button("Record").disabled).toBe(true);
  });
});

describe("the moves of a scanned spool follow the card's rules", () => {
  it("a spool in a bag is not offered a bag again; the move stays", async () => {
    place("Shelf", null, "shelf");
    place("Bag 0001", null, "vacbag");
    const pid = createProfile(profile());
    const spool = addSpool(pid, { ...noSpool, status: "sealed", location: "Bag 0001" });

    await open(spool.code);

    noButton("Put it into a bag");
    expect(button("Move it elsewhere").disabled).toBe(false);
  });

  it("a spool in a slot is offered the place it came from; a spool that is where it came from is not", async () => {
    place("Shelf", null, "shelf");
    const printer = place("Printer", null, "printer");
    const unit = place("Unit", printer, "ams");
    const slot = place("1", unit, "slot");
    const pid = createProfile(profile());
    const spool = addSpool(pid, { ...noSpool, status: "open", location: "Shelf" });

    const plain = await open(spool.code);
    noButton(/^Put it back here/);
    plain.unmount();

    moveSpools({ moves: [{ spoolCode: spool.code, toLocationId: slot }] });
    await open(spool.code);
    expect(button("Put it back here: Shelf").disabled).toBe(false);
  });

  it("a spool that came out of a bag into a slot is offered that bag, and only while it is usable", async () => {
    place("Shelf", null, "shelf");
    const printer = place("Printer", null, "printer");
    const unit = place("Unit", printer, "ams");
    const slot = place("1", unit, "slot");
    place("Bag 0001", null, "vacbag");
    const pid = createProfile(profile());
    const spool = addSpool(pid, { ...noSpool, status: "sealed", location: "Bag 0001" });
    moveSpools({ moves: [{ spoolCode: spool.code, toLocationId: slot }] });

    const usable = await open(spool.code);
    expect(button("Put it back here: Bag 0001").disabled).toBe(false);
    usable.unmount();

    // an empty spool is not put back anywhere by this page: the button is not offered for it
    getDb().update(schema.spools).set({ status: "empty" }).where(eq(schema.spools.id, spool.id)).run();
    await open(spool.code);
    noButton(/^Put it back here/);
  });
});
