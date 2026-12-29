// What a label says: one module for the page and the capability. Size and output are not decided here, so another label size
// or a sheet of labels only adds a layout.

import type { Locale } from "@/i18n/core";
import { fmtNum } from "./format";
import { joinLocationPath, type LocationKind } from "./location-path";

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

/** About two rows of a small line on a 62 x 29 mm label. */
export const ABOVE_PATH_MAX = 40;

/**
 * The places above this one, for the small line: the name itself is the large line. A long path is cut at its start, because
 * the nearest places say the most. Empty for a top level place.
 */
export function abovePath(path: string): string {
  const above = path.split(" / ").slice(0, -1);
  for (let from = 0; from < above.length; from++) {
    const text = `${from > 0 ? "… / " : ""}${joinLocationPath(above.slice(from))}`;
    if (text.length <= ABOVE_PATH_MAX) return text;
  }
  // one name longer than the line: its end
  const nearest = above.at(-1);
  return nearest === undefined ? "" : `…${nearest.slice(1 - ABOVE_PATH_MAX)}`;
}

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
    lines: place.kind === "vacbag" ? [place.code] : [abovePath(place.path), kindName, place.code].filter(Boolean),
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
