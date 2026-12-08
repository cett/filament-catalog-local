import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// The favicon is the dashboard Logo (src/components/nav.tsx) as files Next.js wires into the head by convention:
// src/app/icon.svg, src/app/apple-icon.png and src/app/favicon.ico. These cells pin the files themselves, and tie the
// colours of the vector icon to the ones the Logo and the theme really use, so a restyle that forgets the icon fails here.
const ROOT = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel));
const text = (rel: string) => read(rel).toString("utf8");

const svg = text("src/app/icon.svg");
const nav = text("src/components/nav.tsx");
const css = text("src/app/globals.css");

describe("src/app/icon.svg, the vector icon", () => {
  it("is a square, self-contained SVG without script or external references", () => {
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 64 64"/);
    expect(svg.trimEnd().endsWith("</svg>")).toBe(true);
    expect(svg).not.toMatch(/<script|href=|url\(|<image|<foreignObject/i);
  });

  it("uses the surface and accent colours of the theme for the disc and the dot", () => {
    const surface = css.match(/--color-surface:\s*(#[0-9a-f]{6})/i)?.[1];
    const accent = css.match(/--color-accent:\s*(#[0-9a-f]{6})/i)?.[1];
    expect(surface).toBeTruthy();
    expect(accent).toBeTruthy();
    expect(svg).toContain(`<circle cx="32" cy="32" r="19.2" fill="${surface}"/>`);
    expect(svg).toContain(`<circle cx="32" cy="32" r="6.4" fill="${accent}"/>`);
  });

  it("draws the ring in the colours of the Logo conic gradient, in the order of its stops", () => {
    const stops = nav
      .match(/conic-gradient\(from 210deg, ([^)]+)\)/)?.[1]
      .split(",")
      .map((s) => s.trim());
    expect(stops).toHaveLength(5);
    const wedges = [...svg.matchAll(/<path fill="(#[0-9a-f]{6})"/g)].map((m) => m[1]);
    expect(wedges.length).toBeGreaterThanOrEqual(90);
    // the ring starts on the first stop and passes the middle stops at their quarter positions
    const near = (a: string, b: string) =>
      [1, 3, 5].every((i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)) <= 12);
    expect(near(wedges[0], stops![0])).toBe(true);
    expect(near(wedges[Math.round(wedges.length / 4)], stops![1])).toBe(true);
    expect(near(wedges[Math.round(wedges.length / 2)], stops![2])).toBe(true);
    expect(near(wedges[Math.round((wedges.length * 3) / 4)], stops![3])).toBe(true);
    expect(near(wedges[wedges.length - 1], stops![4])).toBe(true);
  });
});

describe("src/app/apple-icon.png", () => {
  const png = read("src/app/apple-icon.png");

  it("is a real PNG of 180 x 180 pixels", () => {
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(png.subarray(12, 16).toString("ascii")).toBe("IHDR");
    expect(png.readUInt32BE(16)).toBe(180);
    expect(png.readUInt32BE(20)).toBe(180);
  });
});

describe("src/app/favicon.ico", () => {
  const ico = read("src/app/favicon.ico");

  it("is an ICO with the 16, 32 and 48 pixel images the directory announces", () => {
    expect(ico.readUInt16LE(0)).toBe(0); // reserved
    expect(ico.readUInt16LE(2)).toBe(1); // type: icon
    const count = ico.readUInt16LE(4);
    expect(count).toBe(3);
    const sizes: number[] = [];
    for (let i = 0; i < count; i++) {
      const entry = 6 + i * 16;
      sizes.push(ico[entry] || 256);
      // every directory entry points inside the file
      expect(ico.readUInt32LE(entry + 12) + ico.readUInt32LE(entry + 8)).toBeLessThanOrEqual(ico.length);
    }
    expect(sizes.sort((a, b) => a - b)).toEqual([16, 32, 48]);
  });
});
