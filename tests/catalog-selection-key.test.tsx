import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import CatalogPage from "@/app/catalog/page";
import { SpoolSelectionProvider } from "@/components/catalog-page/spool-selection";
import { createProfile } from "@/server/profiles";
import { addSpool } from "@/server/stock";
import { noSpool } from "./capabilities-helpers";
import { profile } from "./helpers";
import { freshDb, removeDbs } from "./locations-helpers";
import { routerStub } from "./next-stubs";

// The catalogue's ticks are kept per address: the provider of the spool table is keyed by the address, so a new filter starts with no
// ticks. The key is read from the page's element tree; the markup does not carry it.

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/catalog",
  useRouter: () => routerStub(),
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

// the provider is rendered only when the table has a row, so one spool is there
beforeEach(() => {
  freshDb();
  addSpool(createProfile(profile({ sku: "KEY" })), { ...noSpool });
});
afterAll(removeDbs);

function findProvider(node: ReactNode): ReactElement | null {
  if (Array.isArray(node)) {
    for (const n of node) {
      const found = findProvider(n);
      if (found) return found;
    }
    return null;
  }
  if (!isValidElement(node)) return null;
  if (node.type === SpoolSelectionProvider) return node;
  return findProvider((node.props as { children?: ReactNode }).children);
}

const keyFor = async (sp: Record<string, string>) => {
  const tree = await CatalogPage({ searchParams: Promise.resolve(sp) });
  const provider = findProvider(tree);
  expect(provider).not.toBeNull();
  return provider?.key;
};

describe("the spool table's selection is keyed by the address", () => {
  it("a different filter gives a different key, so the ticks start over", async () => {
    const a = await keyFor({ view: "spools", q: "KEY" });
    const b = await keyFor({ view: "spools", q: "KE" });
    expect(a).toBeTruthy();
    expect(b).toBeTruthy();
    expect(a).not.toBe(b);
  });

  it("the same address gives the same key, so the ticks stay while the page is refreshed", async () => {
    expect(await keyFor({ view: "spools", q: "KEY" })).toBe(await keyFor({ view: "spools", q: "KEY" }));
  });
});
