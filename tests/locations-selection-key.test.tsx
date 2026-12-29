import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { isValidElement, type ReactNode } from "react";
import { LocationTreeView, type TreeViewParams } from "@/components/locations/tree-view";
import { freshDb, place, removeDbs } from "./locations-helpers";
import { routerStub } from "./next-stubs";

// The places tree keeps the ticks of its spools per address: the spool list is keyed by the address, so another place starts with no
// ticks. The key is read from the tree's element props; the markup does not carry it.

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/locations",
  useRouter: () => routerStub(),
  useSearchParams: () => new URLSearchParams(),
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

beforeEach(freshDb);
afterAll(removeDbs);

/** every reset key handed to a spool list in the tree, in tree order */
function resetKeysIn(node: ReactNode, out: string[] = []): string[] {
  if (Array.isArray(node)) {
    for (const n of node) resetKeysIn(n, out);
    return out;
  }
  if (!isValidElement(node)) return out;
  const props = node.props as Record<string, unknown>;
  if (typeof props.resetKey === "string") out.push(props.resetKey);
  for (const value of Object.values(props)) {
    if (isValidElement(value) || Array.isArray(value)) resetKeysIn(value as ReactNode, out);
  }
  if (props.children !== undefined) resetKeysIn(props.children as ReactNode, out);
  return out;
}

const keysFor = async (params: TreeViewParams) => resetKeysIn(await LocationTreeView({ params }));

describe("the places tree's spool list is keyed by the address", () => {
  it("another place gives another key, so the ticks start over", async () => {
    const room = place("Room", null, "room");
    const other = place("Other", null, "room");
    const a = await keysFor({ id: String(room) });
    const b = await keysFor({ id: String(other) });
    expect(a.length).toBeGreaterThan(0);
    expect(a[0]).toBeTruthy();
    expect(a[0]).not.toBe(b[0]);
  });
});
