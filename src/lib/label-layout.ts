// The sizes of the labels, all in millimetres: the presets, the check of a typed size, the places on an A4 sheet, what fits
// on one label, and the stored choice of the user. Pure functions: the page only draws what they answer.
//
// Every number that reaches the style of a page goes through resolveLayout(), so only checked numbers are printed into CSS.

import { DEFAULT_LABEL_FIELDS, LABEL_FIELDS, type LabelFieldChoice } from "./label-content";

export const A4_MM = { width: 210, height: 297 } as const;
/** The preset sheets: a gap of 2.5 mm between the columns, none between the rows, the grid in the middle of the page. */
export const SHEET_COL_GAP_MM = 2.5;

export const ROLL_SIZES = {
  "62x29": { width: 62, height: 29 },
  "50x30": { width: 50, height: 30 },
  "40x30": { width: 40, height: 30 },
} as const;

export const SHEET_SIZES = {
  "63.5x38.1": { width: 63.5, height: 38.1, cols: 3, rows: 7 },
  "99.1x38.1": { width: 99.1, height: 38.1, cols: 2, rows: 7 },
  "38.1x21.2": { width: 38.1, height: 21.2, cols: 5, rows: 13 },
} as const;

export type LabelMode = "roll" | "sheet";
export type RollSize = keyof typeof ROLL_SIZES | "custom";
export type SheetSize = keyof typeof SHEET_SIZES | "custom";

/** The typed values stay texts, so a half typed number is not rewritten under the user's hands. */
export interface CustomRoll {
  width: string;
  height: string;
}

export interface CustomSheet extends CustomRoll {
  cols: string;
  rows: string;
  /** empty: the grid is in the middle */
  marginLeft: string;
  /** empty: the grid is in the middle */
  marginTop: string;
  colGap: string;
  rowGap: string;
}

export interface LabelSettings {
  mode: LabelMode;
  roll: RollSize;
  sheet: SheetSize;
  customRoll: CustomRoll;
  customSheet: CustomSheet;
  fields: LabelFieldChoice;
}

export const DEFAULT_LABEL_SETTINGS: LabelSettings = {
  mode: "roll",
  roll: "62x29",
  sheet: "63.5x38.1",
  customRoll: { width: "57", height: "32" },
  customSheet: {
    width: "63.5",
    height: "38.1",
    cols: "3",
    rows: "7",
    marginLeft: "",
    marginTop: "",
    colGap: "2.5",
    rowGap: "0",
  },
  fields: DEFAULT_LABEL_FIELDS,
};

export type Layout =
  | { mode: "roll"; width: number; height: number }
  | {
      mode: "sheet";
      width: number;
      height: number;
      cols: number;
      rows: number;
      marginLeft: number;
      marginTop: number;
      colGap: number;
      rowGap: number;
    };

export type LayoutResult =
  | { ok: true; layout: Layout }
  /** size: a value out of range or not a number; count: the columns or rows; fit: the grid runs off the sheet */
  | { ok: false; error: "size" | "count" | "fit" };

/** A typed number, with a decimal comma or point; NaN for anything else. */
export function typedNumber(text: string): number {
  const s = text.trim().replace(",", ".");
  return /^\d{1,4}(\.\d{1,2})?$/.test(s) ? Number(s) : NaN;
}

const within = (v: number, min: number, max: number): boolean => v >= min && v <= max;
/** Millimetres with two decimals: sums of 38.1 must not print as 266.70000000000005. */
const mm = (v: number): number => Math.round(v * 100) / 100;

export function resolveLayout(settings: LabelSettings): LayoutResult {
  if (settings.mode === "roll") {
    if (settings.roll !== "custom") return { ok: true, layout: { mode: "roll", ...ROLL_SIZES[settings.roll] } };
    const width = typedNumber(settings.customRoll.width);
    const height = typedNumber(settings.customRoll.height);
    if (!within(width, 20, 150) || !within(height, 20, 150)) return { ok: false, error: "size" };
    return { ok: true, layout: { mode: "roll", width, height } };
  }

  const custom = settings.sheet === "custom";
  const preset = settings.sheet === "custom" ? null : SHEET_SIZES[settings.sheet];
  const c = settings.customSheet;
  const width = preset ? preset.width : typedNumber(c.width);
  const height = preset ? preset.height : typedNumber(c.height);
  const cols = preset ? preset.cols : typedNumber(c.cols);
  const rows = preset ? preset.rows : typedNumber(c.rows);
  const colGap = custom ? typedNumber(c.colGap) : SHEET_COL_GAP_MM;
  const rowGap = custom ? typedNumber(c.rowGap) : 0;
  if (!within(width, 10, A4_MM.width) || !within(height, 10, A4_MM.height) || !within(colGap, 0, 50) || !within(rowGap, 0, 50))
    return { ok: false, error: "size" };
  if (!Number.isInteger(cols) || !within(cols, 1, 20) || !Number.isInteger(rows) || !within(rows, 1, 40))
    return { ok: false, error: "count" };

  const gridWidth = cols * width + (cols - 1) * colGap;
  const gridHeight = rows * height + (rows - 1) * rowGap;
  const margin = (typed: string, free: number) => (custom && typed.trim() !== "" ? typedNumber(typed) : mm(free / 2));
  const marginLeft = margin(c.marginLeft, A4_MM.width - gridWidth);
  const marginTop = margin(c.marginTop, A4_MM.height - gridHeight);
  if (Number.isNaN(marginLeft) || Number.isNaN(marginTop)) return { ok: false, error: "size" };
  if (marginLeft < 0 || marginTop < 0 || mm(marginLeft + gridWidth) > A4_MM.width || mm(marginTop + gridHeight) > A4_MM.height)
    return { ok: false, error: "fit" };
  return { ok: true, layout: { mode: "sheet", width, height, cols, rows, marginLeft, marginTop, colGap, rowGap } };
}

/** The left top corner of one place on the sheet, counted row by row from 0. */
export function cellPosition(layout: Layout & { mode: "sheet" }, index: number): { x: number; y: number } {
  const col = index % layout.cols;
  const row = Math.floor(index / layout.cols);
  return {
    x: mm(layout.marginLeft + col * (layout.width + layout.colGap)),
    y: mm(layout.marginTop + row * (layout.height + layout.rowGap)),
  };
}

/** The labels on their sheets; null is a place left empty. Only the first sheet starts later, at `start`. */
export function sheetPages<T>(items: readonly T[], perPage: number, start: number): (T | null)[][] {
  if (items.length === 0) return [];
  const skipped = Math.min(Math.max(0, Math.trunc(start) || 0), perPage - 1);
  const cells: (T | null)[] = [...Array<null>(skipped).fill(null), ...items];
  return Array.from({ length: Math.ceil(cells.length / perPage) }, (_, page) =>
    Array.from({ length: perPage }, (_, i) => cells[page * perPage + i] ?? null),
  );
}

// --- what fits on one label

/** Below this a label carries only the QR code and the code. */
export const TINY_BELOW_MM = { width: 40, height: 22 } as const;
/** A phone reads a printed code with difficulty under this module size. */
export const MIN_QR_MODULE_MM = 0.33;
export const LABEL_PADDING_MM = 1.5;
export const LABEL_GAP_MM = 1.5;
export const TITLE_LEADING = 1.1;
export const LINE_LEADING = 1.15;
/** the width of a character of the code against the size of its font, bold: generous on purpose */
const CHAR_WIDTH = 0.66;

export interface LabelGeometry {
  tiny: boolean;
  /** the code under the QR code instead of beside it */
  stacked: boolean;
  qr: number;
  titleSize: number;
  /** how many rows the title may take */
  titleRows: number;
  lineSize: number;
  /** how many rows each small line may take, top to bottom; the text is cut there */
  lineRows: number[];
}

/** an average character of a small line against the size of its font: generous on purpose */
const LINE_CHAR_WIDTH = 0.6;
const LINE_ROWS_MAX = 3;

/**
 * The geometry of one label. The rows are handed out so that the texts can never be higher than the label: every line gets one
 * row first; then the longest ones the rows their length asks for (at most three), then the upper ones a second row, while
 * there is room. `text` says what is printed: the lengths of the small lines, and whether the large line is a short code that
 * needs one row only.
 */
export function labelGeometry(
  width: number,
  height: number,
  lines: number,
  code: string,
  text: { lengths?: readonly number[]; shortTitle?: boolean } = {},
): LabelGeometry {
  const innerWidth = width - 2 * LABEL_PADDING_MM;
  const innerHeight = height - 2 * LABEL_PADDING_MM;

  if (width < TINY_BELOW_MM.width || height < TINY_BELOW_MM.height) {
    const chars = Math.max(1, code.length);
    const size = Math.min(2.6, innerWidth / (chars * CHAR_WIDTH));
    const beside = Math.min(innerHeight, innerWidth - LABEL_GAP_MM - chars * CHAR_WIDTH * size);
    const under = Math.min(innerWidth, innerHeight - size * TITLE_LEADING);
    const stacked = under > beside;
    return { tiny: true, stacked, qr: mm(stacked ? under : beside), titleSize: mm(size), titleRows: 1, lineSize: 0, lineRows: [] };
  }

  const titleSize = width >= 60 ? 4 : width >= 50 ? 3.6 : 3.2;
  const lineSize = width >= 60 ? 2.5 : 2.2;
  const lineRows = Array<number>(lines).fill(1);
  const qr = mm(Math.min(innerHeight, width * 0.43));
  // a low label with every field gives the second row of the title to the lines
  const titleRows = text.shortTitle || 2 * titleSize * TITLE_LEADING + lines * lineSize * LINE_LEADING > innerHeight ? 1 : 2;
  let used = titleRows * titleSize * TITLE_LEADING + lines * lineSize * LINE_LEADING;
  const give = (i: number, upTo: number) => {
    while (lineRows[i]! < upTo && used + lineSize * LINE_LEADING <= innerHeight) {
      lineRows[i]! += 1;
      used += lineSize * LINE_LEADING;
    }
  };
  const rowWidth = innerWidth - LABEL_GAP_MM - qr;
  const lengths = (text.lengths ?? []).slice(0, lines);
  for (const [length, i] of lengths.map((n, i) => [n, i] as const).sort((a, b) => b[0] - a[0])) {
    give(i, Math.min(LINE_ROWS_MAX, Math.ceil((length * LINE_CHAR_WIDTH * lineSize) / rowWidth)));
  }
  for (let i = 0; i < lines; i++) give(i, 2);
  return { tiny: false, stacked: false, qr, titleSize, titleRows, lineSize, lineRows };
}

/** The test line: 50 mm, or on a narrower label the longest whole centimetres that fit. */
export function testLineLength(width: number): number {
  return Math.min(50, Math.max(10, Math.floor((width - 4) / 10) * 10));
}

// --- the stored choice

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown, fallback: string): string => (typeof v === "string" && v.length <= 8 ? v : fallback);
const texts = <T extends object>(v: unknown, defaults: T): T => {
  const from = isObject(v) ? v : {};
  return Object.fromEntries(Object.entries(defaults).map(([k, d]) => [k, text(from[k], d as string)])) as T;
};

/** The settings kept in the browser. Anything that does not fit is replaced by its default; it never throws. */
export function parseLabelSettings(stored: string | null): LabelSettings {
  const d = DEFAULT_LABEL_SETTINGS;
  let v: unknown;
  try {
    v = JSON.parse(stored ?? "");
  } catch {
    // nothing stored yet, or a text that is not JSON: these are print preferences of one browser, so the defaults are the right
    // answer and nothing is lost; the next change on the page overwrites the broken value
    return d;
  }
  if (!isObject(v)) return d;
  const fields = isObject(v.fields) ? v.fields : {};
  return {
    mode: v.mode === "roll" || v.mode === "sheet" ? v.mode : d.mode,
    roll: typeof v.roll === "string" && (v.roll === "custom" || Object.hasOwn(ROLL_SIZES, v.roll)) ? (v.roll as RollSize) : d.roll,
    sheet: typeof v.sheet === "string" && (v.sheet === "custom" || Object.hasOwn(SHEET_SIZES, v.sheet)) ? (v.sheet as SheetSize) : d.sheet,
    customRoll: texts(v.customRoll, d.customRoll),
    customSheet: texts(v.customSheet, d.customSheet),
    fields: Object.fromEntries(LABEL_FIELDS.map((f) => [f, typeof fields[f] === "boolean" ? fields[f] : d.fields[f]])) as LabelFieldChoice,
  };
}
