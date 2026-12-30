import { createElement } from "react";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import PlaceScanPage, { generateMetadata as placeMetadata } from "@/app/l/[code]/page";
import LabelPage from "@/app/locations/labels/page";
import SpoolScanPage from "@/app/s/[code]/page";
import { saveLabelBaseUrlAction } from "@/app/settings-actions";
import { I18nProvider } from "@/i18n/client";
import { tFor } from "@/i18n/core";
import { abovePath, spoolLabel } from "@/lib/label-content";
import { qrDrawing } from "@/lib/qr";
import { SAFE_RETURN } from "@/lib/safe-return";
import { getLabelBaseUrl, saveLabelBaseUrl } from "@/server/app-settings";
import { execute, getCapability } from "@/server/capabilities";
import { labelUrlWarnings, resolveLabelBaseUrl } from "@/server/label-url";
import { labelOf, labelSelection } from "@/server/labels";
import { listLocations } from "@/server/locations";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { addSpool } from "@/server/stock";
import { noSpool } from "./capabilities-helpers";
import { freshDb, place, removeDbs } from "./locations-helpers";
import { profile } from "./helpers";
import { routerStub } from "./next-stubs";
import { renderPage } from "./render-page";

// The base address of the labels, the two scan pages, the label page and the location_label capability.

const request = vi.hoisted(() => ({ headers: new Map<string, string>() }));

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: () => undefined }),
  headers: async () => ({ get: (name: string) => request.headers.get(name) ?? null }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
  usePathname: () => "/",
  useRouter: () => routerStub(),
  useSearchParams: () => new URLSearchParams(),
}));

const t = tFor("en");
const codeOf = (id: number) => listLocations().find((l) => l.id === id)!.code;
const spoolIn = (locationId: number | null, status: (typeof noSpool)["status"] = "sealed") =>
  addSpool(createProfile(profile()), { ...noSpool, status, initialWeightG: 1000, location: null, locationId }).code;

const placePage = async (code: string) => renderPage(await PlaceScanPage({ params: Promise.resolve({ code }) }));
const spoolPage = async (code: string) =>
  renderPage(await SpoolScanPage({ params: Promise.resolve({ code }), searchParams: Promise.resolve({}) }));
// the parts of the page that run in the browser take their language from the provider of the layout
const labelPage = async (params: { place?: string | string[]; spool?: string | string[] }) =>
  renderPage(
    createElement(
      I18nProvider,
      { locale: "en" } as Parameters<typeof I18nProvider>[0],
      await LabelPage({ searchParams: Promise.resolve(params) }),
    ),
  );
const label = (input: Record<string, unknown>) => execute(getCapability("location_label")!, input, { source: "mcp", actor: "agent-a" });
const saveByAgent = (url: string) =>
  execute(getCapability("settings_label_base_url_save")!, { label_base_url: url }, { source: "mcp", actor: "agent-a" });

beforeEach(() => {
  freshDb();
  setSetting("language", "en");
  request.headers = new Map([["host", "localhost:3210"]]);
});
afterAll(() => {
  vi.unstubAllEnvs();
  removeDbs();
});

describe("the base address of the labels", () => {
  it("is stored as an origin, and a blank text removes it", () => {
    saveLabelBaseUrl("  HTTP://Printer.LAN:3210/ ");
    expect(getLabelBaseUrl()).toBe("http://printer.lan:3210");
    saveLabelBaseUrl("   ");
    expect(getLabelBaseUrl()).toBeNull();
  });

  it.each([
    "ftp://host",
    "host:3210",
    "http://host/app",
    "http://host?",
    "http://host#x",
    "http://user@host",
    "http://",
    "javascript:alert(1)",
    "http://ho st",
    `http://${"a".repeat(200)}`,
  ])("refuses %s and stores nothing", (text) => {
    saveLabelBaseUrl("http://kept.lan");
    expect(() => saveLabelBaseUrl(text)).toThrow();
    expect(getLabelBaseUrl()).toBe("http://kept.lan");
  });

  it("is the saved one, else the address the page was reached on", () => {
    expect(resolveLabelBaseUrl("http://viewed.lan")).toBe("http://viewed.lan");
    expect(resolveLabelBaseUrl(null)).toBeNull();
    saveLabelBaseUrl("http://saved.lan");
    expect(resolveLabelBaseUrl("http://viewed.lan")).toBe("http://saved.lan");
  });

  it("is warned about when a phone cannot use it", () => {
    vi.stubEnv("FILAMENT_CATALOG_ALLOWED_HOSTS", "printer.lan");
    expect(labelUrlWarnings("http://printer.lan:3210")).toEqual([]);
    expect(labelUrlWarnings("http://localhost:3210")).toEqual(["loopback"]);
    expect(labelUrlWarnings("http://other.lan")).toEqual(["hostNotAllowed"]);
    vi.unstubAllEnvs();
  });

  it("can be set by an agent only to a host the app answers to", async () => {
    vi.stubEnv("FILAMENT_CATALOG_ALLOWED_HOSTS", "printer.lan");
    expect((await saveByAgent("http://printer.lan:3210")).ok).toBe(true);
    for (const url of [
      "http://elsewhere.example",
      "http://localhost.evil.example",
      "http://printer.lan.elsewhere.example",
      "http://sub.printer.lan",
    ]) {
      expect(await saveByAgent(url)).toMatchObject({ ok: false, error: { code: "rule_violation" } });
      // nothing is written by a refused save
      expect(getLabelBaseUrl()).toBe("http://printer.lan:3210");
    }
    expect(await saveByAgent("http://printer.lan/path")).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    expect(getLabelBaseUrl()).toBe("http://printer.lan:3210");
    // the owner, on the Settings page, may save any host
    const fd = new FormData();
    fd.set("label_base_url", "http://elsewhere.example");
    expect((await saveLabelBaseUrlAction({ ok: false, errors: [] }, fd)).ok).toBe(true);
    expect(getLabelBaseUrl()).toBe("http://elsewhere.example");
    vi.unstubAllEnvs();
  });
});

describe("the label content and its QR code", () => {
  it("names a place by name, the places above, kind and code, a vacuum bag by name and code only", () => {
    const room = place("Room", null, "room");
    const shelf = place("Shelf", room, "shelf");
    const bag = place("Bag 1", room, "vacbag");
    expect(labelOf({ locationId: shelf }, "http://a.lan", "en")).toEqual({
      code: codeOf(shelf),
      url: `http://a.lan/l/${codeOf(shelf)}`,
      title: "Shelf",
      lines: ["Room", t("location.kind.shelf"), codeOf(shelf)],
    });
    // a top level place has nothing above it: no empty line, and its name is not said twice
    expect(labelOf({ locationId: room }, "http://a.lan", "en").lines).toEqual([t("location.kind.room"), codeOf(room)]);
    expect(labelOf({ locationId: bag }, "http://a.lan", "en").lines).toEqual([codeOf(bag)]);
  });

  it("cuts a long path of the places above at its start, so the nearest stay", () => {
    expect(abovePath("Room / Rack / Shelf")).toBe("Room / Rack");
    expect(abovePath("Room")).toBe("");
    const deep = "Hobby room in the cellar / Metal rack by the window / Second shelf / Box";
    expect(abovePath(deep)).toBe("… / Second shelf");
    expect(abovePath(`${"a".repeat(30)} / ${"b".repeat(8)} / X`)).toBe(`… / ${"b".repeat(8)}`);
    const long = `${"c".repeat(20)}${"d".repeat(40)}`;
    expect(abovePath(`${long} / X`)).toBe(`…${"d".repeat(39)}`);
    // exactly as long as the line is kept whole
    expect(abovePath(`${"e".repeat(40)} / X`)).toBe("e".repeat(40));
  });

  it("names a spool by its code, in any case, and leaves out what is not known", () => {
    const code = spoolIn(null);
    const made = labelOf({ spoolCode: code.toLowerCase() }, "http://a.lan", "en");
    expect(made).toMatchObject({ code, title: code, url: `http://a.lan/s/${code}` });
    expect(made.lines).not.toContain("");
    const bare = { code, manufacturer: "M", material: "PLA", colorName: null, diameterMm: null, netWeightG: null };
    expect(spoolLabel(bare, "http://a.lan", "en").lines).toEqual(["M", "PLA"]);
  });

  it("prints the weight of the spool itself, rounded to whole grams; the profile's default only without its own, and no weight line with neither", () => {
    const pid = createProfile(profile({ netWeightG: 800 }));
    const text = (code: string) => labelOf({ spoolCode: code }, "http://a.lan", "en").lines.join(" | ");
    const own = addSpool(pid, { ...noSpool, status: "sealed", initialWeightG: 1234.4, location: null, locationId: null }).code;
    expect(text(own)).toContain("1,234 g");
    expect(text(own)).not.toContain("800 g");
    const byProfile = addSpool(pid, { ...noSpool, status: "sealed", initialWeightG: null, location: null, locationId: null }).code;
    expect(text(byProfile)).toContain("800 g");
    const none = addSpool(createProfile(profile({ netWeightG: null })), {
      ...noSpool,
      status: "sealed",
      initialWeightG: null,
      location: null,
      locationId: null,
    }).code;
    expect(text(none)).not.toContain(" g");
  });

  // a golden of the encoder's output for one address: a change of the library or of the drawing shows here
  it("draws the same code for the same address, with its quiet zone", () => {
    const drawn = qrDrawing("http://printer.lan:3210/s/FC-0001");
    expect(drawn.size).toBe(37);
    // the top left finder pattern starts after the four quiet modules
    expect(drawn.path.startsWith("M4 4h7v1h-7z")).toBe(true);
    expect(qrDrawing("http://printer.lan:3210/s/FC-0001")).toEqual(drawn);
    expect(qrDrawing("http://printer.lan:3210/s/FC-0002").path).not.toBe(drawn.path);
  });
});

describe("the scan page of a place", () => {
  it("says on the page what the label carries: the name and the code only", async () => {
    const shelf = place("Shelf", null, "shelf");
    const page = await placePage(codeOf(shelf));
    expect(page).toContain(t("scan.labelNote"));
  });

  it("takes the code in any case and lists the places and every spool below", async () => {
    const room = place("Hobby room", null, "room");
    const shelf = place("Shelf", room);
    const box = place("Box", shelf, "box");
    const [here, deep] = [spoolIn(room), spoolIn(box, "empty")];
    const elsewhere = spoolIn(place("Other"));

    const page = await placePage(codeOf(room).toLowerCase());
    expect(page).toContain(`href="/l/${codeOf(shelf)}"`);
    expect(page).not.toContain(`href="/l/${codeOf(box)}"`);
    expect(page).toContain(`href="/s/${here}"`);
    expect(page).toContain(`href="/s/${deep}"`);
    expect(page).not.toContain(elsewhere);
    expect(page).toContain("Shelf / Box");
    expect(page).toContain(`href="/locations/labels?place=${room}"`);
  });

  it("is a 404 for a code no place has", async () => {
    await expect(placePage("ZZZZZZZZ")).rejects.toThrow("NOT_FOUND");
    expect((await placeMetadata({ params: Promise.resolve({ code: "ZZZZZZZZ" }) })).title).toBe(t("scan.missing.place"));
  });
});

describe("the scan page of a spool", () => {
  it("shows where it is and records a drying through the event action, coming back to itself", async () => {
    const code = spoolIn(place("Shelf", place("Room", null, "room")));
    const page = await spoolPage(code.toLowerCase());
    expect(page).toContain("Room / Shelf");
    expect(page).toContain(t("scan.dryRecord"));
    expect(page).toContain(`name="returnTo" value="/s/${code}"`);
    expect(SAFE_RETURN.test(`/s/${code}`)).toBe(true);
  });

  it.each(["empty", "discarded"] as const)("offers no drying for a %s spool", async (status) => {
    expect(await spoolPage(spoolIn(null, status))).not.toContain(t("scan.dryRecord"));
  });

  it("is a 404 for a code no spool has", async () => {
    await expect(spoolPage("FC-9999")).rejects.toThrow("NOT_FOUND");
  });
});

describe("the return address of the spool forms", () => {
  it.each(["/catalog", "/catalog?q=a+b&page=2", "/s/FC-0001"])("takes %s", (url) => {
    expect(SAFE_RETURN.test(url)).toBe(true);
  });

  it.each([
    "//elsewhere.example",
    "https://elsewhere.example/s/FC-0001",
    "/s/../data",
    "/s/FC-0001/x",
    "/s/FC-0001?next=//elsewhere.example",
    "/s/",
    "/data",
    "/catalog/../data",
    "",
  ])("refuses %s", (url) => {
    expect(SAFE_RETURN.test(url)).toBe(false);
  });
});

describe("the label page", () => {
  it("shows the label with the address it is viewed on, the warning and the print rules", async () => {
    const room = place("Room", null, "room");
    const page = await labelPage({ place: String(room) });
    expect(page).toContain(`http://localhost:3210/l/${codeOf(room)}`);
    expect(page).toContain(t("labels.warning.loopback"));
    expect(page).toContain("size: 62mm 29mm");
  });

  it("uses the saved address", async () => {
    saveLabelBaseUrl("http://saved.lan");
    const code = spoolIn(null);
    expect(await labelPage({ spool: code })).toContain(`http://saved.lan/s/${code}`);
  });

  it("is a 404 when nothing is chosen", async () => {
    await expect(labelPage({})).rejects.toThrow("NOT_FOUND");
  });

  it("leads back to the places, and has the field of the address with the note on who can read the app", async () => {
    saveLabelBaseUrl("http://saved.lan");
    const room = String(place("Room", null, "room"));
    const page = await labelPage({ place: room });
    expect(page).toContain(`href="/locations"`);
    expect(page).toContain(t("labels.baseUrl"));
    expect(page).toMatch(/name="label_base_url"[^>]*value="http:\/\/saved\.lan"/);
    expect(page).toContain(t("labels.noLogin"));

    // nothing saved: the field stays empty, so a save without typing does not fix the viewed address as the saved one
    saveLabelBaseUrl("");
    const unsaved = await labelPage({ place: room });
    expect(unsaved).toMatch(/name="label_base_url"[^>]*value=""/);
    expect(unsaved).toContain(`placeholder="http://localhost:3210"`);

    // the way back is there even when there is nothing to print
    expect(await labelPage({ spool: "FC-9999" })).toContain(`href="/locations"`);
  });

  it("takes places and spools together, each parameter as often as wanted", async () => {
    const room = place("Room", null, "room");
    const shelf = place("Shelf", room, "shelf");
    const code = spoolIn(shelf);
    const page = await labelPage({ place: [String(room), String(shelf), String(room)], spool: [code, code.toLowerCase()] });
    expect(page).toContain(t("labels.kind.place", { n: 2 }));
    expect(page).toContain(t("labels.kind.spool", { n: 1 }));
    expect(page).not.toContain(t("labels.missing", { count: 1 }));
  });

  it("leaves out what does not exist, and says how many", async () => {
    const room = String(place("Room", null, "room"));
    const page = await labelPage({ place: [room, "999", "1.0"], spool: "FC-9999" });
    expect(page).toContain(t("labels.missing", { count: 3 }));
    expect(page).toContain(t("labels.kind.place", { n: 1 }));

    const nothing = await labelPage({ spool: "FC-9999" });
    expect(nothing).toContain(t("labels.missing", { count: 1 }));
    expect(nothing).not.toContain("label-print");
  });

  it("prints 200 things, and above that says so instead of cutting the choice", async () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => String(1000 + i));
    const full = await labelPage({ place: ids(200) });
    expect(full).toContain(t("labels.missing", { count: 200 }));
    expect(full).not.toContain(t("labels.tooMany", { n: 200, max: 200 }));

    const room = String(place("Room"));
    const over = await labelPage({ place: [room, ...ids(199)], spool: "FC-0001" });
    expect(over).toContain(t("labels.tooMany", { n: 201, max: 200 }));
    expect(over).not.toContain("label-print");
  });
});

describe("the labels of a choice", () => {
  it("come in the order chosen, a vacuum bag as its own kind, a spool with its temperatures", () => {
    const room = place("Room", null, "room");
    const bag = place("Bag 1", room, "vacbag");
    const pid = createProfile(profile({ nozzleTempMinC: 200, nozzleTempMaxC: 220, bedTempMinC: 60, bedTempMaxC: 60, dryingTempC: 50 }));
    const code = addSpool(pid, { ...noSpool, status: "sealed", initialWeightG: 1000, location: null, locationId: room }).code;

    const made = labelSelection({ places: [String(bag), String(room)], spools: [code] }, "http://a.lan", "en");
    if (made.tooMany !== null) throw new Error("too many");
    expect(made.missing).toBe(0);
    expect(made.items.map((i) => [i.kind, i.title])).toEqual([
      ["bag", "Bag 1"],
      ["place", "Room"],
      ["spool", code],
    ]);
    // the line under the name in the list of the page: a bag by its code (its name says nothing about where it is), a place
    // by the path to it, a spool by what it holds
    expect(made.items.map((i) => i.sub)).toEqual([codeOf(bag), "Room", expect.stringContaining("PLA")]);
    expect(made.items[2]).toMatchObject({
      url: `http://a.lan/s/${code}`,
      data: { temps: "200–220 °C · bed 60 °C · drying 50 °C" },
    });
    // what is off by default is not on the label of an agent either
    expect(labelOf({ spoolCode: code }, "http://a.lan", "en").lines.join()).not.toContain("°C");
  });
});

describe("location_label", () => {
  it("answers with the label and its QR code as SVG", async () => {
    saveLabelBaseUrl("http://saved.lan");
    const code = spoolIn(null);
    const answer = await label({ spool_code: code });
    expect(answer).toMatchObject({ ok: true, value: { code, url: `http://saved.lan/s/${code}`, title: code } });
    expect(answer.ok && (answer.value as { qr_svg: string }).qr_svg).toMatch(/^<svg [^>]*viewBox="0 0 \d+ \d+"/);
  });

  it("refuses without a saved address, with both or no key, and an unknown target", async () => {
    const room = place("Room");
    expect(await label({ location_id: room })).toMatchObject({ ok: false, error: { code: "rule_violation" } });
    saveLabelBaseUrl("http://saved.lan");
    expect(await label({})).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    expect(await label({ location_id: room, spool_code: "FC-0001" })).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    expect(await label({ location_id: 999 })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await label({ spool_code: "FC-9999" })).toMatchObject({ ok: false, error: { code: "not_found" } });
  });
});
