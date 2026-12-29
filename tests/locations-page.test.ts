import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { applyLocationConvertAction, previewLocationConvertAction } from "@/app/location-actions";
import LocationsPage, { generateMetadata } from "@/app/locations/page";
import { tFor } from "@/i18n/core";
import { addDryer } from "@/server/equipment";
import { updateLocation } from "@/server/locations";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { addSpool } from "@/server/stock";
import { noSpool } from "./capabilities-helpers";
import { freshDb, place, removeDbs } from "./locations-helpers";
import { profile } from "./helpers";
import { routerStub } from "./next-stubs";
import { renderPage } from "./render-page";

// The Locations page as the server draws it. The dialogs are client components (ui-place-dialogs.test.tsx).

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
const revalidate = vi.hoisted(() => vi.fn());
vi.mock("next/cache", () => ({ revalidatePath: revalidate }));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/locations",
  useRouter: () => routerStub(),
  useSearchParams: () => new URLSearchParams(),
}));

afterAll(removeDbs);

const html = async (params: Record<string, string> = {}) => renderPage(await LocationsPage({ searchParams: Promise.resolve(params) }));
/** The markup as a reader gets it: no tags, one space between words. */
const text = (markup: string) =>
  markup
    .replace(/<!-- -->/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");

const put = (pid: number, locationId: number, status: (typeof noSpool)["status"] = "sealed", initialWeightG = 1000) =>
  addSpool(pid, { ...noSpool, status, initialWeightG, location: null, locationId }).code;

describe.each(["en", "hu"] as const)("the Locations page, language %s", (lang) => {
  const t = tFor(lang);

  beforeEach(() => {
    freshDb();
    setSetting("language", lang);
  });

  it("is titled with the menu label", async () => {
    expect((await generateMetadata()).title).toBe(t("nav.locations"));
  });

  it("offers the labels of a place with everything below it, only where there is something below", async () => {
    const room = place("Room");
    const shelf = place("Shelf", room);
    const box = place("Box", shelf);
    place("Elsewhere");

    const page = await html({ id: String(room) });
    expect(page).toContain(`href="/locations/labels?place=${room}&amp;place=${shelf}&amp;place=${box}"`);
    expect(page).toContain(t("labels.below"));
    expect(await html({ id: String(box) })).not.toContain(t("labels.below"));
  });

  it("an empty tree says so and offers the first place only there", async () => {
    const page = await html();
    expect(text(page)).toContain(t("locations.empty.title"));
    expect(page.match(/<button/g)).toHaveLength(1);
  });

  it("shows the take-over bar only while a location text names no place", async () => {
    const room = place("Room");
    const pid = createProfile(profile());
    put(pid, room);
    const bar = t("locations.convert.bar", { count: 0 });
    const barOne = t("locations.convert.bar", { count: 1 });

    const without = text(await html());
    expect(without).not.toContain(bar);
    expect(without).not.toContain(barOne);

    addSpool(pid, { ...noSpool, location: "Attic" });
    expect(text(await html())).toContain(barOne);
  });

  it("a refused preview or apply of the take-over reads the page again, a good preview does not", async () => {
    addSpool(createProfile(profile()), { ...noSpool, location: "Attic" });
    const form = (item: string, fingerprint?: string) => {
      const fd = new FormData();
      fd.set("choice", JSON.stringify({ items: [{ text: item, action: "new_root" }] }));
      if (fingerprint !== undefined) fd.set("fingerprint", fingerprint);
      return fd;
    };

    revalidate.mockClear();
    expect((await previewLocationConvertAction({ errors: [] }, form("Attic"))).errors).toEqual([]);
    expect(revalidate).not.toHaveBeenCalled();

    // the text was taken over in another tab, or never was there
    expect((await previewLocationConvertAction({ errors: [] }, form("Gone"))).errors).toHaveLength(1);
    expect(revalidate).toHaveBeenCalledTimes(1);

    expect((await applyLocationConvertAction({ errors: [] }, form("Attic", "0".repeat(64)))).errors).toHaveLength(1);
    expect(revalidate).toHaveBeenCalledTimes(2);
  });

  it("shows one number, a pair or the word for empty in the tree, each with a sentence for a screen reader", async () => {
    const room = place("Room");
    const shelf = place("Shelf", room);
    place("Nothing");
    const pid = createProfile(profile());
    put(pid, room);
    put(pid, shelf);
    put(pid, shelf);

    const page = await html({ id: String(room) });
    const sentence = t("locations.tree.counts", { direct: 1, total: 3 });
    // the pair is for the eyes only, the sentence is both the tooltip and the screen-reader text
    expect(page).toContain(
      `title="${sentence}"><span aria-hidden="true" class="mono">1 · 3</span><span class="sr-only">${sentence}</span>`,
    );
    expect(page).toContain(`<span aria-hidden="true" class="mono">2</span>`);
    expect(page).toContain(`>${t("locations.tree.empty")}</span>`);
  });

  it("names the place of an inherited dryer on the drying link, and says just Dry for an own one", async () => {
    const room = place("Hobby room", null, "room");
    const unit = place("Unit", room, "ams");
    updateLocation(room, { dryerProfileId: addDryer({ name: "A" }).id });
    const link = async (id: number) =>
      /<a[^>]*href="\/equipment\?place=(\d+)#dry-from"[^>]*>([^<]*)<\/a>/.exec(await html({ id: String(id) }));

    // the drying takes everything below the bound place, so that place is named
    expect((await link(unit))?.slice(1)).toEqual([String(room), t("slots.dry", { unit: "Hobby room" })]);
    expect((await link(room))?.slice(1)).toEqual([String(room), t("locations.dry")]);
  });

  it("describes the selected place with its way, path, code, counts and places in it", async () => {
    const room = place("Room", null, "room");
    const rack = place("Rack", room, "rack");
    place("Shelf", rack, "shelf");
    const pid = createProfile(profile());
    put(pid, rack);
    put(pid, rack, "empty");
    put(pid, rack, "discarded");

    const page = await html({ id: String(rack) });
    const seen = text(page);
    expect(page).toContain(`href="/locations?id=${room}"`);
    expect(seen).toContain("Room / Rack");
    expect(seen).toContain(t("locations.pathLength", { length: 11, max: 200 }));
    expect(seen).toContain(t("location.kind.rack"));
    expect(seen).toContain(t("locations.count", { direct: 3, total: 3 }));
    const gone = `${t("locations.count.empty", { count: 1 })}, ${t("locations.count.discarded", { count: 1 })}`;
    expect(seen).toContain(t("locations.count.gone", { list: gone }));
    expect(seen).toContain(t("locations.children", { count: 1 }));
    expect(seen).not.toContain(t("locations.slotNote"));
  });

  it("a slot says that nothing goes into it and its new-place button is off", async () => {
    const slot = place("Slot", null, "slot");
    const page = await html({ id: String(slot) });
    expect(text(page)).toContain(t("locations.slotNote"));
    expect(page).toContain(`disabled="">${tFor("hu")("locations.action.new")}</button>`);
  });

  it("lists the spools of the branch with where they are and what is left", async () => {
    const room = place("Room");
    const shelf = place("Shelf", room);
    const box = place("Box", shelf);
    const pid = createProfile(profile());
    const here = put(pid, room, "sealed", 750);
    const deep = put(pid, box);

    const page = await html({ id: String(room) });
    const seen = text(page);
    expect(seen).toContain(t("locations.spools.title", { count: 2 }));
    expect(seen).toContain(here);
    expect(seen).toContain(deep);
    expect(seen).toContain(t("locations.here"));
    expect(seen).toContain("Shelf / Box");
    expect(page).toContain(`href="/filaments/${pid}#keszlet"`);
    // another weight than the usual 1000 g is written next to what is left, the usual one is not
    expect(seen).toMatch(/\/ 750 g/);
    expect(seen).not.toMatch(/\/ 1.?000 g/);
  });

  it("says so when there is no spool", async () => {
    place("Room");
    expect(text(await html())).toContain(t("locations.spools.empty"));
  });

  it("pages the spools by ten with the place kept in the address", async () => {
    const room = place("Room");
    const pid = createProfile(profile());
    for (let i = 0; i < 11; i++) put(pid, room);

    const first = await html({ id: String(room) });
    expect(first).toContain(`href="/locations?id=${room}&amp;page=2"`);
    expect(text(first)).toContain(t("paging.range", { from: 1, to: 10, total: 11 }));
    const second = await html({ id: String(room), page: "2" });
    expect(second).toContain(`href="/locations?id=${room}&amp;page=1"`);
    expect(second.match(/#keszlet/g)).toHaveLength(1);
  });

  it("shows the message of the last change", async () => {
    place("Room");
    expect(await html({ ok: "Saved: Room" })).toContain("Saved: Room");
    expect(await html({ err: "Nope" })).toContain('role="alert"');
  });
});
