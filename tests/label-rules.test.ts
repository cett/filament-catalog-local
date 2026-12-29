import { createHash } from "node:crypto";
import { encode } from "uqr";
import { describe, expect, it } from "vitest";
import { isLoopbackUrl, LABEL_BASE_URL_MAX, parseLabelBaseUrl } from "@/lib/label-base-url";
import { placeLabel, spoolLabel } from "@/lib/label-content";
import { qrDrawing, qrPath, QR_QUIET_ZONE, qrSvg } from "@/lib/qr";

describe("the base address of the labels", () => {
  it("takes http and https with a host and an optional port, and stores the origin", () => {
    expect(parseLabelBaseUrl("http://filament.home")).toBe("http://filament.home");
    expect(parseLabelBaseUrl("  HTTPS://Filament.Home:8443/  ")).toBe("https://filament.home:8443");
    expect(parseLabelBaseUrl("http://filament.home:80")).toBe("http://filament.home");
    expect(parseLabelBaseUrl("http://[::1]:3210")).toBe("http://[::1]:3210");
  });

  it.each([
    "",
    "filament.home",
    "ftp://filament.home",
    "javascript:alert(1)",
    "http://",
    "http://filament.home/app",
    "http://filament.home//",
    "http://filament.home/.",
    "http://filament.home?",
    "http://filament.home?a=1",
    "http://filament.home#top",
    "http://user@filament.home",
    "http://user:pw@filament.home",
    "http://filament.home:99999",
    "http://fila ment.home",
    "http:\\\\filament.home",
  ])("refuses %j", (text) => {
    expect(parseLabelBaseUrl(text)).toBeNull();
  });

  it("refuses an address longer than the limit", () => {
    const host = "a".repeat(LABEL_BASE_URL_MAX - "http://".length);
    expect(parseLabelBaseUrl(`http://${host}`)).toBe(`http://${host}`);
    expect(parseLabelBaseUrl(`http://${host}a`)).toBeNull();
  });

  it("knows the addresses that point back at the reader itself", () => {
    for (const url of ["http://localhost:3000", "http://app.localhost", "http://127.0.0.1", "http://127.1.2.3", "http://[::1]"])
      expect(isLoopbackUrl(url), url).toBe(true);
    for (const url of ["http://filament.home", "http://localhost.example", "http://127.example.org"])
      expect(isLoopbackUrl(url), url).toBe(false);
  });
});

describe("the content of a label", () => {
  const place = { code: "ABCD2345", name: "Shelf A", path: "Room / Rack / Shelf A", kind: "shelf" as const };

  it("a place: the name large, then the path, the kind and the code; the QR opens its page", () => {
    expect(placeLabel(place, "Shelf", "http://filament.home")).toEqual({
      code: "ABCD2345",
      url: "http://filament.home/l/ABCD2345",
      title: "Shelf A",
      lines: ["Room / Rack / Shelf A", "Shelf", "ABCD2345"],
    });
  });

  it("a vacuum bag carries only what stays true: its name and code", () => {
    const bag = placeLabel({ ...place, kind: "vacbag", name: "Bag 0003" }, "Vacuum bag", "http://filament.home");
    expect(bag.title).toBe("Bag 0003");
    expect(bag.lines).toEqual(["ABCD2345"]);
  });

  const spool = { code: "FC-0007", manufacturer: "Acme", material: "PETG", colorName: "Red", diameterMm: 1.75, netWeightG: 1000 };

  it("a spool: the code large, the maker, the material and colour, the size", () => {
    expect(spoolLabel(spool, "http://filament.home", "en")).toEqual({
      code: "FC-0007",
      url: "http://filament.home/s/FC-0007",
      title: "FC-0007",
      lines: ["Acme", "PETG · Red", "1.75 mm · 1,000 g"],
    });
    expect(spoolLabel(spool, "http://filament.home", "hu").lines[2]).toMatch(/^1,75 mm · 1\s?000 g$/);
  });

  it("leaves out what is not known, without an empty line", () => {
    const bare = spoolLabel({ ...spool, colorName: null, diameterMm: null, netWeightG: null }, "http://filament.home", "en");
    expect(bare.lines).toEqual(["Acme", "PETG"]);
  });

  it("an imported code with other characters stays one path segment", () => {
    expect(spoolLabel({ ...spool, code: "A/1 ?#" }, "http://filament.home", "en").url).toBe("http://filament.home/s/A%2F1%20%3F%23");
  });
});

describe("the QR code", () => {
  const url = "http://filament.home/s/FC-0007";

  /** The path read back into a matrix: what is drawn, not what the encoder returned. */
  function read(path: string, size: number): boolean[][] {
    const out = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
    let rest = path;
    for (const [run, x, y, width] of path.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
      for (let i = 0; i < Number(width); i++) out[Number(y)]![Number(x) + i] = true;
      rest = rest.replace(run, "");
    }
    expect(rest).toBe("");
    return out;
  }

  it("draws exactly the modules of a medium-correction code with a 4 module quiet zone", () => {
    const { size, path } = qrDrawing(url);
    const expected = encode(url, { ecc: "M", border: QR_QUIET_ZONE });
    expect(QR_QUIET_ZONE).toBe(4);
    expect(size).toBe(expected.size);
    const matrix = read(path, size);
    expect(matrix).toEqual(expected.data);
    // nothing in the quiet zone, the three finder patterns right inside it
    expect(matrix.slice(0, 4).flat().some(Boolean)).toBe(false);
    expect(matrix.every((row) => !row.slice(0, 4).some(Boolean) && !row.slice(-4).some(Boolean))).toBe(true);
    for (const [x, y] of [
      [4, 4],
      [size - 11, 4],
      [4, size - 11],
    ] as const)
      expect(matrix[y]!.slice(x, x + 7).every(Boolean), `finder at ${x},${y}`).toBe(true);
  });

  it("stays the same picture for the same address (golden)", () => {
    expect(createHash("sha256").update(qrDrawing(url).path).digest("hex")).toBe(
      "f2b72c2321bc1f2c9518f436049ff529306f8967c566d61777bb5aa259a8c4d9",
    );
  });

  it("joins the dark modules of a row into runs", () => {
    expect(qrPath([[true, true, false, true]])).toBe("M0 0h2v1h-2zM3 0h1v1h-1z");
  });

  it("the standalone SVG is black on white and carries none of the text", () => {
    const svg = qrSvg(qrDrawing(url));
    expect(svg).toContain('fill="#fff"');
    expect(svg).toContain('fill="#000"');
    expect(svg).not.toContain("filament");
  });
});
