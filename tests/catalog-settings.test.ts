import { beforeEach, describe, expect, it } from "vitest";
import { getSqlite } from "@/db/client";
import {
  CATALOG_ADDRESS_DEFAULT,
  CATALOG_ADDRESS_KEY,
  CATALOG_ENABLED_KEY,
  parseCatalogAddress,
  parseCatalogEnabled,
} from "@/lib/app-settings";
import { getCatalogAddress, getCatalogEnabled, saveCatalogAddress, saveCatalogEnabled } from "@/server/app-settings";
import { getSetting } from "@/server/settings";
import { AppError } from "@/i18n/errors";

// The catalogue settings (slice 2 of cett/filament-catalog-local#58): the address of the SpoolmanDB list and the on/off switch.
// Both are keys of the settings table. The writer checks the address the same way the download does and stores nothing that
// fails; the reader falls back to the default for a stored value that does not pass.

const EXAMPLE = "https://mirror.example.test/filaments.json";

beforeEach(() => {
  getSqlite().prepare("delete from settings where key in (?, ?)").run(CATALOG_ADDRESS_KEY, CATALOG_ENABLED_KEY);
});

const errorKeyOf = (fn: () => void): string => {
  try {
    fn();
    return "";
  } catch (e) {
    return e instanceof AppError ? e.key : "other";
  }
};

describe("parseCatalogAddress", () => {
  it("is the public default while nothing is stored", () => {
    expect(CATALOG_ADDRESS_DEFAULT).toBe("https://donkie.github.io/SpoolmanDB/filaments.json");
    expect(parseCatalogAddress(null)).toBe(CATALOG_ADDRESS_DEFAULT);
    expect(parseCatalogAddress(undefined)).toBe(CATALOG_ADDRESS_DEFAULT);
  });

  it("gives the stored address when it passes the check", () => {
    expect(parseCatalogAddress(EXAMPLE)).toBe(EXAMPLE);
    expect(parseCatalogAddress("http://127.0.0.1:8080/filaments.json")).toBe("http://127.0.0.1:8080/filaments.json");
  });

  it.each([
    "",
    "not a url",
    "http://mirror.example.test/f.json",
    "ftp://mirror.example.test/f.json",
    "https://agent-a:fixture-pass@mirror.example.test/f.json",
    "http://169.254.169.254/latest/meta-data",
    "https://metadata.google.internal/computeMetadata/v1/",
  ])("gives the default for the stored value %j, which does not pass the check", (value) => {
    expect(parseCatalogAddress(value)).toBe(CATALOG_ADDRESS_DEFAULT);
  });
});

describe("parseCatalogEnabled", () => {
  it("is on while nothing is stored, and for any value that is not 0", () => {
    expect(parseCatalogEnabled(null)).toBe(true);
    expect(parseCatalogEnabled(undefined)).toBe(true);
    expect(parseCatalogEnabled("1")).toBe(true);
    expect(parseCatalogEnabled("garbage")).toBe(true);
  });

  it("is off only for the stored 0", () => {
    expect(parseCatalogEnabled("0")).toBe(false);
  });
});

describe("getCatalogAddress and saveCatalogAddress", () => {
  it("is the default while nothing is stored, and reads the stored address on the next call", () => {
    expect(getCatalogAddress()).toBe(CATALOG_ADDRESS_DEFAULT);
    saveCatalogAddress(EXAMPLE);
    expect(getCatalogAddress()).toBe(EXAMPLE);
  });

  it("stores the normalised address the check returns (surrounding spaces and the host's case go)", () => {
    saveCatalogAddress("  https://Mirror.Example.TEST/filaments.json  ");
    expect(getSetting(CATALOG_ADDRESS_KEY)).toBe("https://mirror.example.test/filaments.json");
  });

  it.each([
    ["", "empty"],
    ["   ", "empty"],
    ["not a url", "unparsable"],
    ["ftp://mirror.example.test/f.json", "scheme"],
    ["http://mirror.example.test/f.json", "host"],
    ["https://agent-a:fixture-pass@mirror.example.test/f.json", "credentials"],
    ["http://169.254.169.254/latest/meta-data", "host"],
    ["https://metadata.google.internal/computeMetadata/v1/", "host"],
  ])("refuses %j (%s) with the catalogue key and stores nothing", (text) => {
    expect(errorKeyOf(() => saveCatalogAddress(text))).toBe("settings.catalog.invalid");
    expect(getSetting(CATALOG_ADDRESS_KEY)).toBeNull();
    expect(getCatalogAddress()).toBe(CATALOG_ADDRESS_DEFAULT);
  });

  it("keeps the previous good value when a later save is refused", () => {
    saveCatalogAddress(EXAMPLE);
    expect(errorKeyOf(() => saveCatalogAddress("http://mirror.example.test/f.json"))).toBe("settings.catalog.invalid");
    expect(getCatalogAddress()).toBe(EXAMPLE);
  });
});

describe("getCatalogEnabled and saveCatalogEnabled", () => {
  it("is on by default, and follows the saved switch", () => {
    expect(getCatalogEnabled()).toBe(true);
    saveCatalogEnabled(false);
    expect(getSetting(CATALOG_ENABLED_KEY)).toBe("0");
    expect(getCatalogEnabled()).toBe(false);
    saveCatalogEnabled(true);
    expect(getSetting(CATALOG_ENABLED_KEY)).toBe("1");
    expect(getCatalogEnabled()).toBe(true);
  });

  it("does not touch the address", () => {
    saveCatalogAddress(EXAMPLE);
    saveCatalogEnabled(false);
    expect(getCatalogAddress()).toBe(EXAMPLE);
  });
});
