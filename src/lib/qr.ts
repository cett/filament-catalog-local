// The QR code of a label: the encoder (uqr) gives the module matrix, the SVG is drawn here, so the page and the capability
// show the same picture. Always black on white, whatever the theme: a scanner needs the contrast.

import { encode } from "uqr";

/** The quiet zone around the code, in modules (the minimum the QR standard asks for). */
export const QR_QUIET_ZONE = 4;

export interface QrDrawing {
  /** modules per side, the quiet zone included: the SVG view box */
  size: number;
  /** the dark modules as one path, one rectangle per horizontal run */
  path: string;
}

export function qrPath(matrix: readonly (readonly boolean[])[]): string {
  let d = "";
  matrix.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (!row[x]) continue;
      let end = x + 1;
      while (row[end]) end++;
      d += `M${x} ${y}h${end - x}v1h-${end - x}z`;
      x = end;
    }
  });
  return d;
}

/** Medium error correction: a printed label gets scratched, and the address is short. */
export function qrDrawing(text: string): QrDrawing {
  const { data, size } = encode(text, { ecc: "M", border: QR_QUIET_ZONE });
  return { size, path: qrPath(data) };
}

/** The drawing as a standalone SVG document (numbers and path letters only: nothing of the text goes into the markup). */
export function qrSvg({ size, path }: QrDrawing): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges">` +
    `<rect width="${size}" height="${size}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`
  );
}
