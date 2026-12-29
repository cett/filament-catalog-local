import { describe, expect, it } from "vitest";
import {
  DEFAULT_LABEL_SETTINGS,
  LABEL_PADDING_MM,
  LINE_LEADING,
  SHEET_SIZES,
  TITLE_LEADING,
  cellPosition,
  labelGeometry,
  parseLabelSettings,
  resolveLayout,
  sheetPages,
  testLineLength,
  typedNumber,
  type LabelSettings,
} from "@/lib/label-layout";

// The sizes of the labels: the presets on an A4 sheet, the check of a typed size, the places on a sheet, what fits on one
// label and the stored choice.

const settings = (over: Partial<LabelSettings> = {}): LabelSettings => ({ ...DEFAULT_LABEL_SETTINGS, ...over });
const sheet = (over: Partial<LabelSettings["customSheet"]> = {}) =>
  resolveLayout(settings({ mode: "sheet", sheet: "custom", customSheet: { ...DEFAULT_LABEL_SETTINGS.customSheet, ...over } }));
const roll = (width: string, height: string) => resolveLayout(settings({ roll: "custom", customRoll: { width, height } }));

describe("the paper", () => {
  it.each([
    ["63.5x38.1", 7.25, 15.15],
    ["99.1x38.1", 4.65, 15.15],
    ["38.1x21.2", 4.75, 10.7],
  ] as const)("puts the grid of %s in the middle of the sheet", (id, left, top) => {
    const made = resolveLayout(settings({ mode: "sheet", sheet: id }));
    expect(made).toEqual({
      ok: true,
      layout: { mode: "sheet", ...SHEET_SIZES[id], marginLeft: left, marginTop: top, colGap: 2.5, rowGap: 0 },
    });
  });

  it("starts with one label of 62 x 29 mm to a page", () => {
    expect(resolveLayout(settings())).toEqual({ ok: true, layout: { mode: "roll", width: 62, height: 29 } });
  });

  it("takes a typed size with a comma or a point, and nothing else", () => {
    expect([typedNumber(" 63,5 "), typedNumber("21.2"), typedNumber("40")]).toEqual([63.5, 21.2, 40]);
    for (const bad of ["", "-5", "4e2", "1.234", "abc", "12 mm", "99999"]) expect(typedNumber(bad)).toBeNaN();
  });

  it("takes a label on a roll from 20 to 150 mm each way", () => {
    expect(roll("20", "150")).toEqual({ ok: true, layout: { mode: "roll", width: 20, height: 150 } });
    for (const [w, h] of [
      ["19.99", "30"],
      ["30", "150.5"],
      ["", "30"],
      ["30", "x"],
    ])
      expect(roll(w!, h!)).toEqual({ ok: false, error: "size" });
  });

  it("takes a grid that just fits the sheet, and refuses one that runs off it", () => {
    // 2 x 105 = 210 and 3 x 99 = 297: the whole sheet
    const whole = { cols: "2", rows: "3", width: "105", height: "99", colGap: "0", rowGap: "0" };
    expect(sheet(whole)).toMatchObject({ ok: true, layout: { marginLeft: 0, marginTop: 0 } });
    expect(sheet({ ...whole, width: "105.01" })).toEqual({ ok: false, error: "fit" });
    expect(sheet({ ...whole, height: "99.01" })).toEqual({ ok: false, error: "fit" });
    expect(sheet({ ...whole, colGap: "0.01" })).toEqual({ ok: false, error: "fit" });
    // a typed margin counts too
    expect(sheet({ ...whole, marginLeft: "0.1" })).toEqual({ ok: false, error: "fit" });
    expect(sheet({ marginTop: "20" })).toMatchObject({ ok: true, layout: { marginTop: 20, marginLeft: 7.25 } });
    expect(sheet({ marginTop: "31" })).toEqual({ ok: false, error: "fit" });
    expect(sheet({ marginTop: "x" })).toEqual({ ok: false, error: "size" });
  });

  it("refuses a count or a size out of range", () => {
    for (const bad of [{ cols: "0" }, { cols: "21" }, { rows: "41" }, { rows: "2.5" }, { cols: "" }])
      expect(sheet(bad)).toEqual({ ok: false, error: "count" });
    for (const bad of [{ width: "9" }, { height: "298" }, { colGap: "51" }, { rowGap: "" }])
      expect(sheet(bad)).toEqual({ ok: false, error: "size" });
  });

  it("places the labels row by row", () => {
    const made = resolveLayout(settings({ mode: "sheet" }));
    if (!made.ok || made.layout.mode !== "sheet") throw new Error("expected a sheet");
    expect(cellPosition(made.layout, 0)).toEqual({ x: 7.25, y: 15.15 });
    expect(cellPosition(made.layout, 4)).toEqual({ x: 73.25, y: 53.25 });
    expect(cellPosition(made.layout, 20)).toEqual({ x: 139.25, y: 243.75 });
  });

  it("leaves places empty on the first sheet only, and makes as many sheets as needed", () => {
    expect(sheetPages([1, 2, 3], 4, 0)).toEqual([[1, 2, 3, null]]);
    expect(sheetPages([1, 2, 3], 4, 2)).toEqual([
      [null, null, 1, 2],
      [3, null, null, null],
    ]);
    // a start past the sheet is its last place, a nonsense start is the first
    expect(sheetPages([1], 4, 9)).toEqual([[null, null, null, 1]]);
    expect(sheetPages([1], 4, Number.NaN)).toEqual([[1, null, null, null]]);
    expect(sheetPages([], 4, 2)).toEqual([]);
  });

  it("draws a test line of 50 mm, shorter only on a narrow label", () => {
    expect([testLineLength(150), testLineLength(62), testLineLength(54), testLineLength(50), testLineLength(40)]).toEqual([
      50, 50, 50, 40, 30,
    ]);
    expect(testLineLength(20)).toBe(10);
  });
});

describe("what fits on one label", () => {
  it("is the QR code and the code alone under 40 mm of width or 22 mm of height", () => {
    expect(labelGeometry(40, 22, 3, "ABCD2345").tiny).toBe(false);
    expect(labelGeometry(39.9, 30, 3, "ABCD2345").tiny).toBe(true);
    expect(labelGeometry(60, 21.9, 3, "ABCD2345").tiny).toBe(true);
    expect(labelGeometry(38.1, 21.2, 3, "ABCD2345")).toMatchObject({ tiny: true, stacked: false, qr: 18.2, lineRows: [] });
    // too narrow for the code beside: under it
    expect(labelGeometry(20, 20, 0, "ABCD2345")).toMatchObject({ tiny: true, stacked: true });
  });

  it("keeps the large label as it was: a 26 mm code, a title of two rows, the path on two", () => {
    expect(labelGeometry(62, 29, 3, "ABCD2345")).toEqual({
      tiny: false,
      stacked: false,
      qr: 26,
      titleSize: 4,
      titleRows: 2,
      lineSize: 2.5,
      lineRows: [2, 2, 1],
    });
  });

  // a spool: maker, material and colour, size, temperatures; the last line is by far the longest
  const spool = { lengths: [12, 26, 14, 41], shortTitle: true };

  it("gives a spool one row for its code, and the rows to the lines that need them, the temperatures first", () => {
    expect(labelGeometry(62, 29, 4, "FC-0001", spool)).toMatchObject({ titleRows: 1, lineRows: [2, 2, 1, 2] });
    expect(labelGeometry(50, 30, 4, "FC-0001", spool)).toMatchObject({ titleRows: 1, lineRows: [2, 2, 2, 3] });
    // with room for one row more only, the longest line gets it, not the upper one
    expect(labelGeometry(62, 24, 4, "FC-0001", spool).lineRows).toEqual([1, 1, 1, 2]);
  });

  it("gives no line more than three rows, however long it is", () => {
    expect(labelGeometry(62, 100, 2, "FC-0001", { lengths: [400, 5] }).lineRows).toEqual([3, 2]);
  });

  // whatever the size, the number and the length of the fields, the rows handed out are never higher than the label
  it("never hands out more rows than the label holds", () => {
    for (let width = 40; width <= 150; width += 0.5)
      for (let height = 22; height <= 150; height += 1)
        for (let lines = 0; lines <= 4; lines++)
          for (const text of [{}, spool, { lengths: [200, 200, 200, 200] }]) {
            const g = labelGeometry(width, height, lines, "FC-0001", text);
            const used = g.titleRows * g.titleSize * TITLE_LEADING + g.lineRows.reduce((a, r) => a + r, 0) * g.lineSize * LINE_LEADING;
            if (used > height - 2 * LABEL_PADDING_MM + 1e-9) throw new Error(`${width} x ${height}, ${lines} lines: ${used}`);
            if (g.lineRows.length !== lines || g.lineRows.some((r) => r < 1 || r > 3)) throw new Error(`${width} x ${height}: rows`);
            if (g.qr > height - 2 * LABEL_PADDING_MM + 1e-9 || g.qr > width) throw new Error(`${width} x ${height}: qr ${g.qr}`);
          }
  });

  it("keeps the code and its text inside a tiny label", () => {
    for (let width = 10; width < 40; width += 0.5)
      for (let height = 10; height <= 60; height += 1) {
        const g = labelGeometry(width, height, 0, "ABCD2345");
        expect(g.qr).toBeGreaterThan(0);
        expect(g.qr).toBeLessThanOrEqual(width - 2 * LABEL_PADDING_MM + 1e-9);
        expect(g.qr + (g.stacked ? g.titleSize * TITLE_LEADING : 0)).toBeLessThanOrEqual(height - 2 * LABEL_PADDING_MM + 0.01);
      }
  });
});

describe("the stored choice", () => {
  it("is read back as it was stored", () => {
    const mine = settings({
      mode: "sheet",
      sheet: "custom",
      customSheet: { ...DEFAULT_LABEL_SETTINGS.customSheet, cols: "4", marginTop: "12,5" },
      fields: { ...DEFAULT_LABEL_SETTINGS.fields, temps: true, path: false },
    });
    expect(parseLabelSettings(JSON.stringify(mine))).toEqual(mine);
  });

  it.each([null, "", "not json", "null", "[]", "7", '"sheet"'])("is the default for %s", (stored) => {
    expect(parseLabelSettings(stored)).toEqual(DEFAULT_LABEL_SETTINGS);
  });

  it("takes the default for each value that does not fit, and keeps the rest", () => {
    const stored = JSON.stringify({
      mode: "poster",
      roll: "toString",
      sheet: "99.1x38.1",
      customRoll: { width: 57, height: "40" },
      customSheet: { cols: "1".repeat(9) },
      fields: { temps: "yes", color: false, other: true },
    });
    expect(parseLabelSettings(stored)).toEqual({
      ...DEFAULT_LABEL_SETTINGS,
      sheet: "99.1x38.1",
      customRoll: { width: "57", height: "40" },
      fields: { ...DEFAULT_LABEL_SETTINGS.fields, color: false },
    });
  });
});
