"use client";

// The label page: which labels and how many of each, on a roll or an A4 sheet of which size, with which fields; the preview,
// the print and the test sheet. The size, the fields and the mode are kept in the browser, because they belong to the printer
// at this machine. Printed is only what stands in .label-print.

import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { Field } from "@/components/field";
import { LabelFace, len } from "@/components/label-sheet";
import { useLocale, useT } from "@/i18n/client";
import { fmtNum } from "@/lib/format";
import { labelLines, type LabelField } from "@/lib/label-content";
import {
  A4_MM,
  DEFAULT_LABEL_SETTINGS,
  MIN_QR_MODULE_MM,
  ROLL_SIZES,
  SHEET_SIZES,
  cellPosition,
  labelGeometry,
  parseLabelSettings,
  resolveLayout,
  sheetPages,
  testLineLength,
  type Layout,
  type LabelSettings,
} from "@/lib/label-layout";
import { qrDrawing, type QrDrawing } from "@/lib/qr";
import type { LabelItem, LabelKind } from "@/server/labels";

export const LABEL_SETTINGS_KEY = "filament-labels";
const COPIES_MAX = 9;
const KINDS: readonly LabelKind[] = ["place", "spool", "bag"];

// Written out as literals on purpose: the i18n check finds a key only where its text appears in the source.
const KIND_LABEL: Record<LabelKind, string> = {
  place: "labels.kind.place",
  spool: "labels.kind.spool",
  bag: "labels.kind.bag",
};
const KIND_FIELDS: Record<LabelKind, readonly LabelField[]> = {
  place: ["path", "kind", "placeCode"],
  spool: ["maker", "color", "size", "temps"],
  bag: ["bagCode"],
};
const FIELD_LABEL: Record<LabelField, string> = {
  path: "labels.field.path",
  kind: "labels.field.kind",
  placeCode: "labels.field.placeCode",
  bagCode: "labels.field.placeCode",
  maker: "labels.field.maker",
  color: "labels.field.color",
  size: "labels.field.size",
  temps: "labels.field.temps",
};
const ERROR_LABEL = { size: "labels.error.size", count: "labels.error.count", fit: "labels.error.fit" } as const;

const paged = (layout: Layout): string => (layout.mode === "roll" ? `${layout.width}mm ${layout.height}mm` : "A4");

/** The print rules of the chosen paper. They live on this page, so no other page gets the paper size. */
const printCss = (layout: Layout | null): string => `.label-print { display: none; }
@media print {
  ${layout ? `@page { size: ${paged(layout)}; margin: 0; }` : ""}
  html, body { margin: 0; padding: 0; background: #fff; min-height: 0; }
  body *:not(:has(.label-print)):not(.label-print):not(.label-print *) { display: none !important; }
  main, .label-page, .label-printer { display: block !important; margin: 0 !important; padding: 0 !important; max-width: none !important; }
  .label-print { display: block !important; }
  .label-out { break-after: page; break-inside: avoid; overflow: hidden; }
  .label-out:last-child { break-after: auto; }
}`;

const mmBox = (x: number, y: number, width: number, height: number): CSSProperties => ({
  position: "absolute",
  left: len(x),
  top: len(y),
  width: len(width),
  height: len(height),
});

/** A line of a known length, to measure the scale of a print with. */
function Ruler({ length, style }: { length: number; style: CSSProperties }) {
  return (
    <div style={{ textAlign: "center", color: "#000", fontSize: len(2.5), lineHeight: 1.2, width: len(length), ...style }}>
      {length} mm
      <div style={{ boxSizing: "border-box", height: len(2), border: `${len(0.25)} solid #000`, borderTop: 0 }} />
    </div>
  );
}

const frame: CSSProperties = { boxSizing: "border-box", border: `${len(0.2)} solid #000` };

function TestPrint({ layout }: { layout: Layout }) {
  if (layout.mode === "roll") {
    const line = testLineLength(layout.width);
    return (
      <div className="label-out" style={{ ...frame, position: "relative", width: len(layout.width), height: len(layout.height) }}>
        <Ruler length={line} style={{ position: "absolute", left: len((layout.width - line) / 2), top: len(layout.height / 2 - 3) }} />
      </div>
    );
  }
  return (
    <div className="label-out" style={{ position: "relative", width: len(A4_MM.width), height: len(A4_MM.height) }}>
      {Array.from({ length: layout.cols * layout.rows }, (_, i) => {
        const { x, y } = cellPosition(layout, i);
        return <div key={i} style={{ ...mmBox(x, y, layout.width, layout.height), ...frame }} />;
      })}
      <Ruler length={50} style={{ position: "absolute", left: len((A4_MM.width - 50) / 2), top: len(1) }} />
    </div>
  );
}

function Choice({ on, onPick, children }: { on: boolean; onPick: () => void; children: ReactNode }) {
  return (
    <button type="button" className={`chip ${on ? "chip-on" : ""}`} aria-pressed={on} onClick={onPick}>
      {children}
    </button>
  );
}

function Typed({ label, value, onType, hint }: { label: string; value: string; onType: (v: string) => void; hint?: string }) {
  return (
    <Field className="min-w-0 flex-1 basis-24" label={label}>
      <input
        className="input w-full"
        inputMode="decimal"
        maxLength={8}
        placeholder={hint}
        value={value}
        onChange={(e) => onType(e.target.value)}
      />
    </Field>
  );
}

/** What a label stands for. Not its address: that one changes when the base address is saved, the choices must not. */
const idOf = (item: LabelItem): string => `${item.kind}:${item.code}`;

export function LabelPrinter({ items, address }: { items: LabelItem[]; address?: ReactNode }) {
  const t = useT();
  const locale = useLocale();
  const num = (v: number) => fmtNum(v, 2, locale);
  const [settings, setSettings] = useState<LabelSettings>(DEFAULT_LABEL_SETTINGS);
  const kinds = KINDS.filter((k) => items.some((i) => i.kind === k));
  // the bags come last: they are printed only when asked for, or when there is nothing else
  const [picked, setPicked] = useState<LabelKind | null>(null);
  const kind = picked && kinds.includes(picked) ? picked : kinds[0]!;
  const [copies, setCopies] = useState<Record<string, number>>({});
  const [start, setStart] = useState(0);
  const [index, setIndex] = useState(0);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(LABEL_SETTINGS_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (stored !== null) setSettings(parseLabelSettings(stored));
    } catch {
      /* the storage can be switched off: the defaults stay */
    }
    const done = () => setTesting(false);
    window.addEventListener("afterprint", done);
    return () => window.removeEventListener("afterprint", done);
  }, []);

  const change = (patch: Partial<LabelSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    try {
      localStorage.setItem(LABEL_SETTINGS_KEY, JSON.stringify(next));
    } catch {
      /* not kept, the page works the same */
    }
  };

  const drawings = useMemo(() => new Map<string, QrDrawing>(items.map((i) => [i.url, qrDrawing(i.url)])), [items]);
  const result = resolveLayout(settings);
  const layout = result.ok ? result.layout : null;
  const chosen = items.filter((i) => i.kind === kind);
  const printed = chosen.flatMap((i) => Array<LabelItem>(copies[idOf(i)] ?? 1).fill(i));

  const tiny = layout !== null && labelGeometry(layout.width, layout.height, 0, "").tiny;
  const smallest = layout
    ? Math.min(...chosen.map((i) => labelGeometry(layout.width, layout.height, 0, i.code).qr / drawings.get(i.url)!.size))
    : Infinity;
  const perPage = layout?.mode === "sheet" ? layout.cols * layout.rows : 1;
  const startAt = Math.min(start, perPage - 1);
  const pages = layout?.mode === "sheet" ? sheetPages(printed, perPage, startAt) : [];
  const shown = Math.min(index, printed.length - 1);
  const hero = printed[layout?.mode === "sheet" ? 0 : shown]!;

  const face = (item: LabelItem, props: { className?: string; style?: CSSProperties } = {}) => (
    <LabelFace
      width={layout!.width}
      height={layout!.height}
      code={item.code}
      title={item.title}
      lines={labelLines(item.data, settings.fields)}
      qr={drawings.get(item.url)!}
      qrAlt={t("labels.qrAlt", { url: item.url })}
      {...props}
    />
  );

  const print = (test: boolean) => {
    // the paper must show the new content before the print dialog reads it
    flushSync(() => setTesting(test));
    window.print();
  };

  const size = (w: number, h: number) => `${num(w)} × ${num(h)}`;
  const custom = (settings.mode === "roll" ? settings.roll : settings.sheet) === "custom";
  const typedRoll = (patch: Partial<LabelSettings["customRoll"]>) => change({ customRoll: { ...settings.customRoll, ...patch } });
  const typedSheet = (patch: Partial<LabelSettings["customSheet"]>) => change({ customSheet: { ...settings.customSheet, ...patch } });

  return (
    <div className="label-printer grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <style>{printCss(layout)}</style>

      <section className="card min-w-0 space-y-4">
        <div className="space-y-2">
          <h2 className="h-eyebrow">{t("labels.what")}</h2>
          <div className="flex flex-wrap gap-1.5">
            {kinds.map((k) => (
              <Choice
                key={k}
                on={k === kind}
                onPick={() => {
                  setPicked(k);
                  setIndex(0);
                }}
              >
                {t(KIND_LABEL[k], { n: items.filter((i) => i.kind === k).length })}
              </Choice>
            ))}
          </div>
          {kind !== "bag" && kinds.includes("bag") && <p className="text-sm text-muted">{t("labels.bagsApart")}</p>}
          <ul className="max-h-72 space-y-1.5 overflow-y-auto">
            {chosen.map((i) => {
              const n = copies[idOf(i)] ?? 1;
              const set = (to: number) => setCopies({ ...copies, [idOf(i)]: Math.min(COPIES_MAX, Math.max(1, to)) });
              return (
                <li key={i.url} className="flex items-center gap-2 rounded-lg border border-line px-2.5 py-1.5">
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                    <span className="font-medium">{i.title}</span>
                    <span className="block text-xs text-muted">{i.sub}</span>
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={n <= 1}
                    aria-label={t("labels.copies.less", { name: i.title })}
                    onClick={() => set(n - 1)}
                  >
                    −
                  </button>
                  <span className="mono w-4 text-center">{n}</span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={n >= COPIES_MAX}
                    aria-label={t("labels.copies.more", { name: i.title })}
                    onClick={() => set(n + 1)}
                  >
                    +
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="space-y-2">
          <h2 className="h-eyebrow">{t("labels.size")}</h2>
          <div className="flex flex-wrap gap-1.5">
            <Choice on={settings.mode === "roll"} onPick={() => change({ mode: "roll" })}>
              {t("labels.mode.roll")}
            </Choice>
            <Choice on={settings.mode === "sheet"} onPick={() => change({ mode: "sheet" })}>
              {t("labels.mode.sheet")}
            </Choice>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {settings.mode === "roll"
              ? (Object.keys(ROLL_SIZES) as (keyof typeof ROLL_SIZES)[]).map((id) => (
                  <Choice key={id} on={settings.roll === id} onPick={() => change({ roll: id })}>
                    {size(ROLL_SIZES[id].width, ROLL_SIZES[id].height)} mm
                  </Choice>
                ))
              : (Object.keys(SHEET_SIZES) as (keyof typeof SHEET_SIZES)[]).map((id) => {
                  const s = SHEET_SIZES[id];
                  return (
                    <Choice key={id} on={settings.sheet === id} onPick={() => change({ sheet: id })}>
                      {t("labels.sheetPreset", { size: size(s.width, s.height), n: s.cols * s.rows })}
                    </Choice>
                  );
                })}
            <Choice on={custom} onPick={() => change(settings.mode === "roll" ? { roll: "custom" } : { sheet: "custom" })}>
              {t("labels.custom")}
            </Choice>
          </div>
          {custom && settings.mode === "roll" && (
            <div className="flex flex-wrap gap-2.5">
              <Typed label={t("labels.custom.width")} value={settings.customRoll.width} onType={(width) => typedRoll({ width })} />
              <Typed label={t("labels.custom.height")} value={settings.customRoll.height} onType={(height) => typedRoll({ height })} />
            </div>
          )}
          {custom && settings.mode === "sheet" && (
            <div className="flex flex-wrap gap-2.5">
              <Typed label={t("labels.custom.cols")} value={settings.customSheet.cols} onType={(cols) => typedSheet({ cols })} />
              <Typed label={t("labels.custom.rows")} value={settings.customSheet.rows} onType={(rows) => typedSheet({ rows })} />
              <Typed label={t("labels.custom.width")} value={settings.customSheet.width} onType={(width) => typedSheet({ width })} />
              <Typed label={t("labels.custom.height")} value={settings.customSheet.height} onType={(height) => typedSheet({ height })} />
              <Typed
                label={t("labels.custom.marginLeft")}
                hint={t("labels.custom.centred")}
                value={settings.customSheet.marginLeft}
                onType={(marginLeft) => typedSheet({ marginLeft })}
              />
              <Typed
                label={t("labels.custom.marginTop")}
                hint={t("labels.custom.centred")}
                value={settings.customSheet.marginTop}
                onType={(marginTop) => typedSheet({ marginTop })}
              />
              <Typed label={t("labels.custom.colGap")} value={settings.customSheet.colGap} onType={(colGap) => typedSheet({ colGap })} />
              <Typed label={t("labels.custom.rowGap")} value={settings.customSheet.rowGap} onType={(rowGap) => typedSheet({ rowGap })} />
            </div>
          )}
          {!result.ok && (
            <p role="alert" className="text-sm text-danger">
              {t(ERROR_LABEL[result.error])}
            </p>
          )}
        </div>

        <fieldset className="space-y-1.5">
          <legend className="h-eyebrow mb-2">{t("labels.fields")}</legend>
          {tiny && <p className="text-sm text-warn">{t("labels.tiny")}</p>}
          {KIND_FIELDS[kind].map((field) => (
            <label key={field} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={settings.fields[field]}
                disabled={tiny}
                onChange={(e) => change({ fields: { ...settings.fields, [field]: e.target.checked } })}
              />
              {t(FIELD_LABEL[field])}
            </label>
          ))}
        </fieldset>

        {address}
      </section>

      <section className="min-w-0 space-y-3">
        {layout && (
          <div className="card space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="h-eyebrow">{t("labels.preview")}</h2>
              <p className="text-sm text-muted">
                {layout.mode === "roll"
                  ? t("labels.summary.roll", { count: printed.length, size: size(layout.width, layout.height) })
                  : t("labels.summary.sheet", { count: printed.length, pages: pages.length, per: perPage })}
              </p>
            </div>
            {layout.mode === "roll" ? (
              <>
                {/* at its real size, smaller only where the screen is narrower than the label */}
                <div className="flex justify-center" style={{ containerType: "inline-size" }}>
                  <div style={{ "--mm": `min(1mm, calc(100cqw / ${layout.width}))` } as CSSProperties}>
                    {face(hero, { className: "label-sheet rounded-sm outline outline-1 outline-line" })}
                  </div>
                </div>
                {printed.length > 1 && (
                  <div className="flex items-center justify-center gap-3">
                    <button
                      type="button"
                      className="btn btn-sm"
                      aria-label={t("labels.prev")}
                      onClick={() => setIndex((shown - 1 + printed.length) % printed.length)}
                    >
                      ‹
                    </button>
                    <span className="mono text-sm text-muted">
                      {shown + 1} / {printed.length}
                    </span>
                    <button
                      type="button"
                      className="btn btn-sm"
                      aria-label={t("labels.next")}
                      onClick={() => setIndex((shown + 1) % printed.length)}
                    >
                      ›
                    </button>
                  </div>
                )}
              </>
            ) : (
              <>
                <p className="text-sm text-muted">{t("labels.start", { n: startAt + 1 })}</p>
                <div className="mx-auto w-full max-w-[420px]" style={{ containerType: "inline-size" }}>
                  <div
                    className="relative overflow-hidden bg-white"
                    style={{ "--mm": `calc(100cqw / ${A4_MM.width})`, width: len(A4_MM.width), height: len(A4_MM.height) } as CSSProperties}
                  >
                    {Array.from({ length: perPage }, (_, i) => {
                      const { x, y } = cellPosition(layout, i);
                      const item = pages[0]?.[i];
                      return (
                        <button
                          key={i}
                          type="button"
                          aria-label={t("labels.startAt", { n: i + 1 })}
                          aria-pressed={i === startAt}
                          onClick={() => setStart(i)}
                          className={`overflow-hidden outline-dashed outline-1 -outline-offset-1 outline-gray-400 ${i < startAt ? "bg-gray-300" : "bg-white"}`}
                          style={mmBox(x, y, layout.width, layout.height)}
                        >
                          {item && face(item)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
            <dl className="text-center text-sm">
              <dt className="text-faint">{t("labels.address")}</dt>
              <dd className="mono break-all">{hero.url}</dd>
            </dl>
            {smallest < MIN_QR_MODULE_MM && (
              <p role="alert" className="text-sm text-warn">
                {t("labels.qrSmall", { mm: num(smallest) })}
              </p>
            )}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary" disabled={!layout} onClick={() => print(false)}>
            {t("labels.printN", { n: printed.length })}
          </button>
          <button type="button" className="btn" disabled={!layout} onClick={() => print(true)}>
            {t("labels.test")}
          </button>
        </div>
        {layout && (
          <p className="text-sm text-muted">
            {t("labels.printHelp", { paper: layout.mode === "sheet" ? "A4" : `${size(layout.width, layout.height)} mm` })}
          </p>
        )}
      </section>

      <div className="label-print" style={{ "--mm": "1mm" } as CSSProperties}>
        {layout && testing && <TestPrint layout={layout} />}
        {layout?.mode === "roll" &&
          !testing &&
          printed.map((item, i) => (
            <div key={i} className="label-out" style={{ width: len(layout.width), height: len(layout.height) }}>
              {face(item)}
            </div>
          ))}
        {layout?.mode === "sheet" &&
          !testing &&
          pages.map((cells, page) => (
            <div key={page} className="label-out" style={{ position: "relative", width: len(A4_MM.width), height: len(A4_MM.height) }}>
              {cells.map((item, i) => {
                if (!item) return null;
                const { x, y } = cellPosition(layout, i);
                return (
                  <div key={i} style={mmBox(x, y, layout.width, layout.height)}>
                    {face(item)}
                  </div>
                );
              })}
            </div>
          ))}
      </div>
    </div>
  );
}
