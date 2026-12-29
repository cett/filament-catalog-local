// One label as it is printed: the QR code on the left, the texts on the right, in millimetres. White with black text in every
// theme, and nothing grows it: a long name or path is cut after two lines. Another label size only adds a layout here.

import { QrCode } from "@/components/qr-code";
import { LABEL_SIZE_MM, type LabelContent } from "@/lib/label-content";

export function LabelSheet({ label, qrAlt }: { label: LabelContent; qrAlt: string }) {
  return (
    <div
      // an outline, not a border: a border would take room from the sticker, and the QR code would not fit
      className="label-sheet mx-auto flex items-center gap-[1.5mm] overflow-hidden rounded-sm bg-white p-[1.5mm] text-black outline outline-1 outline-line"
      style={{ width: `${LABEL_SIZE_MM.width}mm`, height: `${LABEL_SIZE_MM.height}mm` }}
    >
      <QrCode text={label.url} label={qrAlt} className="h-[26mm] w-[26mm] shrink-0" />
      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <p className="line-clamp-2 text-[4mm] font-bold leading-[1.1]">{label.title}</p>
        {label.lines.map((line, i) => (
          <p key={i} className="line-clamp-2 text-[2.5mm] leading-[1.15]">
            {line}
          </p>
        ))}
      </div>
    </div>
  );
}
