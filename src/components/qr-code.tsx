import type { CSSProperties } from "react";
import type { QrDrawing } from "@/lib/qr";

/** The QR code of an address as an SVG of its own: black on white in every theme. */
export function QrCode({ drawing, label, style }: { drawing: QrDrawing; label: string; style?: CSSProperties }) {
  const { size, path } = drawing;
  return (
    <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges" className="shrink-0" style={style}>
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}
