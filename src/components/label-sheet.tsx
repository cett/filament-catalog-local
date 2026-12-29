// One label as it is printed, the same component for the preview and for the paper. Every length is a multiple of --mm: one
// millimetre on paper, a scaled one in a preview. White with black text in every theme, and nothing grows it: the texts are
// cut at the rows labelGeometry() hands out.

import type { CSSProperties } from "react";
import { QrCode } from "@/components/qr-code";
import { LABEL_GAP_MM, LABEL_PADDING_MM, LINE_LEADING, TITLE_LEADING, labelGeometry, type LabelGeometry } from "@/lib/label-layout";
import type { QrDrawing } from "@/lib/qr";

/** A length in millimetres, in the unit of the surrounding --mm. */
export const len = (mm: number): string => `calc(var(--mm) * ${mm})`;

/** Cut after so many rows, with an ellipsis. */
const clamp = (rows: number): CSSProperties => ({
  display: "-webkit-box",
  WebkitBoxOrient: "vertical",
  WebkitLineClamp: rows,
  overflow: "hidden",
});

export function LabelFace({
  width,
  height,
  code,
  title,
  lines,
  qr,
  qrAlt,
  className = "",
  style,
}: {
  width: number;
  height: number;
  code: string;
  title: string;
  lines: string[];
  qr: QrDrawing;
  qrAlt: string;
  className?: string;
  style?: CSSProperties;
}) {
  const g: LabelGeometry = labelGeometry(width, height, lines.length, code, {
    lengths: lines.map((line) => line.length),
    shortTitle: title === code,
  });
  return (
    <span
      className={`flex items-center overflow-hidden bg-white text-left text-black ${g.stacked ? "flex-col justify-center" : ""} ${className}`}
      style={{
        boxSizing: "border-box",
        width: len(width),
        height: len(height),
        padding: len(LABEL_PADDING_MM),
        gap: g.stacked ? 0 : len(LABEL_GAP_MM),
        ...style,
      }}
    >
      <QrCode drawing={qr} label={qrAlt} style={{ width: len(g.qr), height: len(g.qr) }} />
      <span className={`block min-w-0 [overflow-wrap:anywhere] ${g.stacked ? "max-w-full text-center" : "flex-1"}`}>
        {/* a label too small for texts says the code, so it can be found by eye and typed in */}
        {/* the code of a tiny label is in the fixed width font: its box is sized by the number of its characters */}
        <span
          className={`font-bold ${g.tiny ? "font-mono" : ""}`}
          style={{ ...clamp(g.titleRows), fontSize: len(g.titleSize), lineHeight: TITLE_LEADING }}
        >
          {g.tiny ? code : title}
        </span>
        {!g.tiny &&
          lines.map((line, i) => (
            <span key={i} style={{ ...clamp(g.lineRows[i]!), fontSize: len(g.lineSize), lineHeight: LINE_LEADING }}>
              {line}
            </span>
          ))}
      </span>
    </span>
  );
}
