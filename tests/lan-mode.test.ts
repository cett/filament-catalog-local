import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LanBanner } from "@/components/lan-banner";
import { tFor } from "@/i18n/core";
import { saveLabelBaseUrl } from "@/server/app-settings";
import { lanAddress, labelUrlWarnings, resolveLabelBaseUrl } from "@/server/label-url";
import { freshDb, removeDbs } from "./locations-helpers";

// The app side of the Windows launcher's local network mode: the launcher says the mode with FILAMENT_CATALOG_LAN_URL. The
// labels take that address while none is saved, the label pages warn about it, and every page shows the bar.

const LAN = "http://192.168.1.20:3210";

beforeEach(() => {
  freshDb();
  vi.stubEnv("FILAMENT_CATALOG_LAN_URL", LAN);
  vi.stubEnv("FILAMENT_CATALOG_ALLOWED_HOSTS", "192.168.1.20,printer.lan");
});
afterEach(() => vi.unstubAllEnvs());
afterAll(removeDbs);

describe("the address on the labels", () => {
  it("is the saved one, else the network address, else the one the page was reached on", () => {
    expect(resolveLabelBaseUrl("http://127.0.0.1:3210")).toBe(LAN);
    expect(resolveLabelBaseUrl(null)).toBe(LAN);
    saveLabelBaseUrl("http://printer.lan");
    expect(resolveLabelBaseUrl("http://127.0.0.1:3210")).toBe("http://printer.lan");
  });

  it.each(["", "not a url", "http://192.168.1.20:3210/path", "file:///x"])("ignores a network address %j", (value) => {
    vi.stubEnv("FILAMENT_CATALOG_LAN_URL", value);
    expect(lanAddress()).toBeNull();
    expect(resolveLabelBaseUrl("http://viewed.lan")).toBe("http://viewed.lan");
  });

  it("asks to keep the machine's address fixed, or says that another address is on the label", () => {
    expect(labelUrlWarnings(LAN)).toEqual(["reserveAddress"]);
    expect(labelUrlWarnings("http://printer.lan")).toEqual(["notLanAddress"]);
    expect(labelUrlWarnings("http://localhost:3210")).toEqual(["loopback", "notLanAddress"]);
  });

  it("says nothing about the network while the mode is off", () => {
    vi.stubEnv("FILAMENT_CATALOG_LAN_URL", undefined as unknown as string);
    expect(labelUrlWarnings("http://printer.lan")).toEqual([]);
  });
});

describe("the bar on the pages", () => {
  const html = (address: string | null) => renderToStaticMarkup(createElement(LanBanner, { t: tFor("en"), address }));

  it("names the address, the missing password and the way to switch off", () => {
    const out = html(lanAddress());
    expect(out).toContain(LAN);
    expect(out).toContain("no password");
    expect(out).toContain("lan-off.bat");
  });

  it("is not there while the mode is off", () => {
    expect(html(null)).toBe("");
  });
});
