// What a label says: one module for the page and the capability. The size and the layout are decided in label-layout.ts, so
// the content does not depend on them.

import type { Locale } from "@/i18n/core";
import { fmtNum } from "./format";
import { joinLocationPath, type LocationKind } from "./location-path";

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

/** What can be switched off on a label. The title and the QR code are always printed. */
export const LABEL_FIELDS = ["path", "kind", "placeCode", "bagCode", "maker", "color", "size", "temps"] as const;
export type LabelField = (typeof LABEL_FIELDS)[number];
export type LabelFieldChoice = Record<LabelField, boolean>;

/** The temperatures are long and seldom needed at the shelf: off until asked for. */
export const DEFAULT_LABEL_FIELDS: LabelFieldChoice = {
  path: true,
  kind: true,
  placeCode: true,
  bagCode: true,
  maker: true,
  color: true,
  size: true,
  temps: false,
};

/** The texts of one label, already in the language of the app; an empty string is something that is not known. */
export type LabelData =
  | { type: "place"; bag: boolean; path: string; kindName: string; code: string }
  | { type: "spool"; manufacturer: string; material: string; color: string; size: string; temps: string };

/** The small lines of a label with the chosen fields. */
export function labelLines(data: LabelData, on: LabelFieldChoice = DEFAULT_LABEL_FIELDS): string[] {
  let lines: string[];
  if (data.type === "place") {
    // a vacuum bag is carried around and refilled: only what stays true is printed on it
    lines = data.bag
      ? [on.bagCode ? data.code : ""]
      : [on.path ? data.path : "", on.kind ? data.kindName : "", on.placeCode ? data.code : ""];
  } else {
    const material = [on.maker ? data.material : "", on.color ? data.color : ""].filter(Boolean).join(" · ");
    lines = [on.maker ? data.manufacturer : "", material, on.size ? data.size : "", on.temps ? data.temps : ""];
  }
  return lines.filter((line) => line !== "");
}

export const placeScanPath = (code: string): string => `/l/${encodeURIComponent(code)}`;
export const spoolScanPath = (code: string): string => `/s/${encodeURIComponent(code)}`;
/** The label page with the labels of these spools, in the order given. */
export const spoolLabelsPath = (codes: readonly string[]): string =>
  `/locations/labels?${codes.map((code) => `spool=${encodeURIComponent(code)}`).join("&")}`;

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

export const placeData = (place: { code: string; path: string; kind: LocationKind }, kindName: string): LabelData & { type: "place" } => ({
  type: "place",
  bag: place.kind === "vacbag",
  path: abovePath(place.path),
  kindName,
  code: place.code,
});

export function placeLabel(
  place: { code: string; name: string; path: string; kind: LocationKind },
  kindName: string,
  base: string,
): LabelContent {
  return {
    code: place.code,
    url: base + placeScanPath(place.code),
    title: place.name,
    lines: labelLines(placeData(place, kindName)),
  };
}

export interface LabelSpool {
  code: string;
  manufacturer: string;
  material: string;
  colorName: string | null;
  diameterMm: number | null;
  netWeightG: number | null;
}

export function spoolData(spool: LabelSpool, locale: Locale, temps = ""): LabelData & { type: "spool" } {
  const size = [
    spool.diameterMm === null ? null : `${fmtNum(spool.diameterMm, 2, locale)} mm`,
    spool.netWeightG === null ? null : `${fmtNum(spool.netWeightG, 0, locale)} g`,
  ];
  return {
    type: "spool",
    manufacturer: spool.manufacturer,
    material: spool.material,
    color: spool.colorName ?? "",
    size: size.filter(Boolean).join(" · "),
    temps,
  };
}

export function spoolLabel(spool: LabelSpool, base: string, locale: Locale): LabelContent {
  return {
    code: spool.code,
    url: base + spoolScanPath(spool.code),
    title: spool.code,
    lines: labelLines(spoolData(spool, locale)),
  };
}
