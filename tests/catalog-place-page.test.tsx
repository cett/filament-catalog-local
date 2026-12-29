import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import CatalogPage from "@/app/catalog/page";
import { createProfile } from "@/server/profiles";
import { addSpool } from "@/server/stock";
import { noSpool } from "./capabilities-helpers";
import { profile } from "./helpers";
import { freshDb, place, removeDbs } from "./locations-helpers";
import { tFor } from "@/i18n/core";
import { routerStub } from "./next-stubs";
import { renderPage } from "./render-page";

// the page renders in Hungarian by default; the expectations come from the same keys the page reads
const t = tFor("hu");

// The place filter of the catalogue's spool table, on the whole page: the page reads the place from its address, keeps the spools of
// the place and of everything below it, shows the chip with the path, and the chip's clear link drops the place again.

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/catalog",
  useRouter: () => routerStub(),
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

beforeEach(freshDb);
afterAll(removeDbs);

const page = (sp: Record<string, string>) => renderPage(CatalogPage({ searchParams: Promise.resolve(sp) }));

/** Room with a shelf in it, and another room; four spools: on the shelf, in the room, in the other room, and in no place. */
function seed() {
  const room = place("Room", null, "room");
  place("Shelf", room, "shelf");
  place("Other", null, "room");
  const pid = createProfile(profile({ sku: "PLACE-PAGE" }));
  const at = (location: string | null) => addSpool(pid, { ...noSpool, location }).code;
  return {
    room,
    codes: {
      onShelf: at("Room / Shelf"),
      inRoom: at("Room"),
      otherRoom: at("Other"),
      noPlace: at(null),
    },
  };
}

describe("the place filter of the catalogue page", () => {
  it("shows the spools of the place and of everything below it, and no others", async () => {
    const { room, codes } = seed();
    const html = await page({ view: "spools", place: String(room) });
    expect(html).toContain(codes.onShelf);
    expect(html).toContain(codes.inRoom);
    expect(html).not.toContain(codes.otherRoom);
    expect(html).not.toContain(codes.noPlace);
  });

  it("names the place in a chip, and the chip's clear link drops the place", async () => {
    const { room } = seed();
    const html = await page({ view: "spools", place: String(room) });
    expect(html).toContain(t("catalog.place.filter", { path: "Room" }));
    const clear = new RegExp(`<a[^>]*href="([^"]*)"[^>]*>${t("catalog.place.clear")}</a>`).exec(html);
    expect(clear, "a clear link").not.toBeNull();
    expect(clear![1].replace(/&amp;/g, "&")).not.toContain("place=");
  });

  it("an unknown place filters nothing and shows no chip", async () => {
    const { codes } = seed();
    const html = await page({ view: "spools", place: "99999" });
    for (const code of Object.values(codes)) expect(html).toContain(code);
    expect(html).not.toContain(t("catalog.place.clear"));
  });

  it("the filter form has the place choice selected, so a later filter change keeps it", async () => {
    const { room } = seed();
    const html = await page({ view: "spools", place: String(room) });
    expect(html).toMatch(new RegExp(`<select[^>]*name="place"`));
    expect(html).toContain(`<option value="${room}" selected`);
  });

  it("the choices name every place with its full path and its spool count", async () => {
    seed();
    const html = await page({ view: "spools" });
    expect(html).toContain("Room (2)");
    expect(html).toContain("Room / Shelf (1)");
    expect(html).toContain("Other (1)");
  });

  it("the choice is only in the spool table: the other views have no place filter at all", async () => {
    const { room } = seed();
    const html = await page({ view: "cards", place: String(room) });
    expect(html).not.toContain('name="place"');
    expect(html).not.toContain(t("catalog.place.clear"));
  });
});
