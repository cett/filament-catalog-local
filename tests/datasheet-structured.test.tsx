import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FilamentDatasheet } from "@/components/filament-page/datasheet";
import { tFor, type Locale } from "@/i18n/core";
import { FIELDS } from "@/lib/fields";
import { makeFormat } from "@/lib/format";
import type { ProfileFull } from "@/server/profiles";

// a stored row has every field, an unset one is NULL (not undefined)
const base = {
  ...Object.fromEntries(FIELDS.map((f) => [f.key, null])),
  id: 7,
  manufacturer: "TestCo",
  productName: "Test PLA",
  materialFamily: "PLA",
} as unknown as ProfileFull["profile"];

function sheet(over: Record<string, unknown>, locale: Locale = "en", prov: ProfileFull["provenance"] = {}) {
  return renderToStaticMarkup(
    <FilamentDatasheet
      p={{ ...base, ...over } as ProfileFull["profile"]}
      prov={prov}
      sourceById={new Map()}
      O={() => null}
      t={tFor(locale)}
      fm={makeFormat(locale)}
      locale={locale}
    />,
  );
}
const row = (html: string, label: string) => html.match(new RegExp(`<dt>${label}</dt><dd[^>]*>(.*?)</dd>`))?.[1];

describe("the datasheet rows of the structured fields", () => {
  it("shows a marker as its label, the country by name, the lists comma separated", () => {
    const html = sheet({ finishKind: "matte", countryOfOrigin: "DE", tags: "a,b", pattern: "marble" });
    expect(row(html, "Finish \\(marker\\)")).toContain("Matte");
    expect(row(html, "Country of origin")).toContain("Germany (DE)");
    expect(row(html, "Tags")).toContain("a, b");
    expect(row(html, "Pattern \\(marker\\)")).toContain("Marble");
  });

  it("speaks Hungarian in the Hungarian UI", () => {
    const html = sheet({ finishKind: "glossy", countryOfOrigin: "DE" }, "hu");
    expect(row(html, "Felület \\(jelölés\\)")).toContain("Fényes");
    expect(row(html, "Származási ország")).toContain("Németország (DE)");
  });

  it("draws one swatch per colour of the hex list, with the colours in the label", () => {
    const html = sheet({ colorHexes: "#AA0000,#00BB00,#0000CC" });
    expect(html.match(/<span class="inline-block h-4 w-4[^"]*" style="background:#[0-9A-Fa-f]{6}" title="#[0-9A-Fa-f]{6}">/g)).toHaveLength(
      3,
    );
    expect(html).toContain('aria-label="Colour swatches: #AA0000, #00BB00, #0000CC"');
  });

  it("keeps the three-state markers yes / no, and leaves an unset marker out of the list", () => {
    const html = sheet({ glow: false, translucent: true, isRefill: null });
    expect(row(html, "Glow in the dark \\(marker\\)")).toContain("no");
    expect(row(html, "Translucent \\(marker\\)")).toContain("yes");
    expect(html).not.toContain("Refill pack");
  });

  it("flags only the EAN codes whose check digit is wrong, and says which", () => {
    const good = sheet({ eans: "4006381333931" });
    expect(good).not.toContain("check digit");
    const mixed = sheet({ eans: "4006381333931,4006381333932" });
    expect(row(mixed, "EAN codes")).toContain("(check digit does not match: 4006381333932)");
    expect(row(mixed, "EAN codes")).not.toContain("match: 4006381333931");
    expect(mixed).toContain('title="The check digit of this code does not match"');
  });

  it("shows the transmission distance with its unit", () => {
    expect(row(sheet({ transmissionDistanceMm: 2.5 }), "Transmission distance \\(TD\\)")).toContain("2.5 mm");
  });

  it("counts the new empty fields as missing, like every other empty field of its group", () => {
    const empty = sheet({});
    const filled = sheet({ tags: "a", countryOfOrigin: "HU" });
    const missing = (html: string) => Number(html.match(/Identification<span[^>]*>(\d+) fields? missing/)?.[1]);
    expect(missing(empty) - missing(filled)).toBe(2);
  });
});
