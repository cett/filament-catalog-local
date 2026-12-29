// What a label says: one module for the page and the capability. Size and output are not decided here, so another label size
// or a sheet of labels only adds a layout.

import type { Locale } from "@/i18n/core";
import { fmtNum } from "./format";
import type { LocationKind } from "./location-path";

/** The one label size there is: one label, one page. */
export const LABEL_SIZE_MM = { width: 62, height: 29 } as const;

export interface LabelContent {
  /** the place code or the spool code */
  code: string;
  /** the address the QR code carries */
  url: string;
  /** the large line */
  title: string;
  /** the small lines, top to bottom */
  lines: string[];
}

export const placeScanPath = (code: string): string => `/l/${encodeURIComponent(code)}`;
export const spoolScanPath = (code: string): string => `/s/${encodeURIComponent(code)}`;

export function placeLabel(
  place: { code: string; name: string; path: string; kind: LocationKind },
  kindName: string,
  base: string,
): LabelContent {
  return {
    code: place.code,
    url: base + placeScanPath(place.code),
    title: place.name,
    // a vacuum bag is carried around and refilled: only what stays true is printed on it
    lines: place.kind === "vacbag" ? [place.code] : [place.path, kindName, place.code],
  };
}

export function spoolLabel(
  spool: {
    code: string;
    manufacturer: string;
    material: string;
    colorName: string | null;
    diameterMm: number | null;
    netWeightG: number | null;
  },
  base: string,
  locale: Locale,
): LabelContent {
  const size = [
    spool.diameterMm === null ? null : `${fmtNum(spool.diameterMm, 2, locale)} mm`,
    spool.netWeightG === null ? null : `${fmtNum(spool.netWeightG, 0, locale)} g`,
  ];
  return {
    code: spool.code,
    url: base + spoolScanPath(spool.code),
    title: spool.code,
    lines: [spool.manufacturer, [spool.material, spool.colorName], size]
      .map((line) => (Array.isArray(line) ? line.filter(Boolean).join(" · ") : line))
      .filter((line) => line !== ""),
  };
}
