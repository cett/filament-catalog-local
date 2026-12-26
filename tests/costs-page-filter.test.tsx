import { describe, expect, it, vi } from "vitest";
import CostsPage from "@/app/costs/page";
import { createProfile } from "@/server/profiles";
import { addSpoolEvent, createPurchase } from "@/server/stock";
import { todayIso } from "@/lib/format";
import { profile } from "./helpers";
import { renderPage } from "./render-page";
import { routerStub } from "./next-stubs";

// The filament filter of the Costs page, on the whole page: every choice can be told apart, and the value it sends stays the
// profile id.

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/costs",
  useRouter: () => routerStub(),
  useSearchParams: () => new URLSearchParams(),
}));

const noEv = { remainingG: null, usedG: null, isEstimate: false, dryTempC: null, dryHours: null, newStatus: null, note: null };

/** A profile with one spool that a print of today used, so the profile is among the choices. */
function usedProfile(over: Parameters<typeof profile>[0]): number {
  const profileId = createProfile(profile(over));
  const r = createPurchase({
    purchasedAt: todayIso(),
    seller: null,
    orderReference: null,
    currency: "HUF",
    shippingTotal: null,
    discountTotal: null,
    orderTotal: null,
    sourceKind: "manual",
    sourceReference: null,
    notes: null,
    receivedAt: null,
    location: null,
    items: [{ profileId, variant: null, quantity: 1, unitPrice: 5000, shippingShare: 0, discountShare: 0 }],
  });
  addSpoolEvent(r.spoolIds[0], { ...noEv, type: "print_use", at: todayIso(), usedG: "10", note: "Part", printFailed: false } as never);
  return profileId;
}

/** The choices of the filament filter as [value, label], without the "any" choice. */
function filamentChoices(html: string): [string, string][] {
  const select = /<select[^>]*name="profile"[^>]*>([\s\S]*?)<\/select>/.exec(html);
  if (!select) throw new Error("no filament filter");
  return [...select[1].matchAll(/<option value="([^"]*)"[^>]*>([^<]*)<\/option>/g)]
    .map((m) => [m[1], m[2]] as [string, string])
    .filter(([value]) => value !== "");
}

describe("the filament filter of the Costs page", () => {
  it("names each choice by maker, product and colour, adds the SKU where two read the same, and sends the profile id", async () => {
    const white = usedProfile({ colorName: "White", sku: "T-WH" });
    const first = usedProfile({ sku: "T-BK-1" });
    const second = usedProfile({ sku: "T-BK-2" });

    const html = await renderPage(CostsPage({ searchParams: Promise.resolve({}) }));

    expect(filamentChoices(html)).toEqual([
      [String(first), "TestCo Test PLA · Black (T-BK-1)"],
      [String(second), "TestCo Test PLA · Black (T-BK-2)"],
      [String(white), "TestCo Test PLA · White"],
    ]);
  });
});
