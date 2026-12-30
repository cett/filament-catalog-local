// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import SpoolScanPage from "@/app/s/[code]/page";
import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import * as schema from "@/db/schema";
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
