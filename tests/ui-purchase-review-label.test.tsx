// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PurchaseUpdateReview } from "@/components/purchase-update-review";
import type { PurchaseReview } from "@/lib/purchase-review";
import { renderLocalized } from "./ui-helpers";

// The summary of a purchase edit names a changed shop address with its translated label, never the raw key.
vi.mock("@/app/actions", () => ({ applyPurchaseUpdateAction: vi.fn(async () => ({ errors: [] as string[] })) }));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));

const review = {
  plan: {
    header: [{ field: "sellerUrl", before: "https://before.example/", after: "https://after.example/" }],
    items: [],
    spoolsToCreate: [],
    spoolsToDelete: [],
    spoolsToMove: [],
    blocked: [],
    costBefore: { perItem: [], total: null },
    costAfter: { perItem: [], total: null },
    warnings: [],
    fingerprint: "fp",
  },
  input: JSON.stringify({ currency: "HUF", items: [] }),
} as unknown as PurchaseReview;

describe("the purchase edit summary: the shop address row", () => {
  it("labels the changed address with the translated name, not the raw key", () => {
    const { container } = renderLocalized(
      <PurchaseUpdateReview purchaseId={7} review={review} profiles={[]} stored={[]} currencyBefore="HUF" onBack={() => undefined} />,
      "en",
    );
    expect(container.textContent).toContain("Shop URL");
    expect(container.textContent).toContain("https://before.example/");
    expect(container.textContent).toContain("https://after.example/");
    expect(container.textContent).not.toContain("purchase.form.sellerUrl");
    expect(screen.getAllByText("Shop URL").length).toBeGreaterThan(0);
  });
});
