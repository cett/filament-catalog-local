import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import ComparePage from "@/app/compare/page";
import { SwatchRow } from "@/components/swatch-row";
import { previewHexes } from "@/lib/profile-values";
import { createProfile } from "@/server/profiles";
import { profile } from "./helpers";
import { routerStub } from "./next-stubs";
import { renderPage } from "./render-page";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => routerStub(),
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

describe("the comparison shows the structured values as text", () => {
  it("a marker by its label, the country by name, the lists separated by a comma and a space (default language: Hungarian)", async () => {
    const a = createProfile(
      profile({ productName: "Cmp A", finishKind: "matte", countryOfOrigin: "DE", tags: "b,a", colorHexes: "#112233,#445566", glow: true }),
    );
    const b = createProfile(profile({ productName: "Cmp B", sku: "CMP-B", pattern: "marble" }));
    const html = await renderPage(ComparePage({ searchParams: Promise.resolve({ ids: `${a},${b}` }) }));
    expect(html).toContain("Matt");
    expect(html).toContain("Németország (DE)");
    expect(html).toContain("a, b");
    expect(html).toContain("#112233, #445566");
    expect(html).toContain("Márvány");
    expect(html).not.toContain(">matte<");
    expect(html).not.toContain(">DE<");
  });
});

describe("previewHexes and SwatchRow never let a non-colour text reach a style attribute", () => {
  it("previewHexes keeps only complete #RRGGBB items, in the stored list form", () => {
    expect(previewHexes("#112233, #44556, red;background:url(x) #AABBCC;")).toBe("#112233,#AABBCC");
    expect(previewHexes("")).toBe("");
    expect(previewHexes("#12345G")).toBe("");
  });

  it("SwatchRow draws only valid colours even when it is handed a raw list (own guard, independent of the caller's)", () => {
    const html = renderToStaticMarkup(<SwatchRow hexes={"red;background:url(x),#00FF00,#12345G,#0000ff"} label="x" />);
    expect(html.match(/<span class="inline-block/g)).toHaveLength(2);
    expect(html).not.toMatch(/url|red/);
  });

  it("SwatchRow renders nothing for an empty or all-invalid list", () => {
    expect(renderToStaticMarkup(<SwatchRow hexes={null} label="x" />)).toBe("");
    expect(renderToStaticMarkup(<SwatchRow hexes={"nope,#12"} label="x" />)).toBe("");
  });
});
