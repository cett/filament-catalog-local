// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SpoolBagActions } from "@/components/filament-page/spool-bag-actions";
import { I18nProvider } from "@/i18n/client";
import en from "@/i18n/en.json";

// The bag buttons of one spool card. "Take out" sends the place the bag is in (empty for the top level); "to a bag" opens the bag
// dialog, which sends no parent field: the domain puts the bag where the spool is.

vi.mock("@/app/spool-bulk-actions", () => ({
  moveSpoolsBulkAction: vi.fn(async () => ({ errors: [] })),
  bagSpoolsBulkAction: vi.fn(async () => ({ errors: [] })),
  openBagsBulkAction: vi.fn(async () => ({ errors: [] })),
}));

afterEach(cleanup);

const renderCard = (bag: { parentId: number | null } | null) =>
  render(
    <I18nProvider locale="en">
      <SpoolBagActions code="FC-0001" spoolId={1} bag={bag} places={[]} returnTo="/catalog" bagable />
    </I18nProvider>,
  );

describe("the take-out form of a spool card sends the place its bag is in", () => {
  it("sends the bag's parent place", () => {
    const { container } = renderCard({ parentId: 7 });
    expect((container.querySelector('input[name="locationId"]') as HTMLInputElement).value).toBe("7");
    expect((container.querySelector('input[name="codes"]') as HTMLInputElement).value).toBe('["FC-0001"]');
  });

  it("sends the top level (empty) for a bag that is at the top", () => {
    const { container } = renderCard({ parentId: null });
    expect((container.querySelector('input[name="locationId"]') as HTMLInputElement).value).toBe("");
  });
});

describe("the bag dialog of a spool card sends no parent until a place is picked", () => {
  it("opens without a parentId field when the page gives no start", () => {
    renderCard(null);
    fireEvent.click(screen.getByRole("button", { name: en["catalog.bulk.toBag"] }));
    expect(document.querySelector('input[name="parentId"]')).toBeNull();
  });
});

// the card's own bag dialog starts like the table's: the place the domain picks for the spool, and the default name under it
describe("the bag dialog of a spool card starts with the domain's place and its default name", () => {
  const renderWith = (parent: number | null) =>
    render(
      <I18nProvider locale="en">
        <SpoolBagActions
          code="FC-0001"
          spoolId={7}
          bag={null}
          places={[]}
          returnTo="/filaments/1"
          bagable
          bagDefaults={{ parents: new Map([[7, parent]]), names: new Map<number | null, string>([[parent, "Bag 0002"]]) }}
        />
      </I18nProvider>,
    );

  it("sends the place the spool's bag would go to, and names the bag by default", () => {
    renderWith(3);
    fireEvent.click(screen.getByRole("button", { name: en["catalog.bulk.toBag"] }));
    expect((document.querySelector('input[name="parentId"]') as HTMLInputElement).value).toBe("3");
    expect((document.querySelector('input[name="name"]') as HTMLInputElement).value).toBe("Bag 0002");
  });

  it("sends the top level (empty) when the spool's bag would go to the top", () => {
    renderWith(null);
    fireEvent.click(screen.getByRole("button", { name: en["catalog.bulk.toBag"] }));
    expect((document.querySelector('input[name="parentId"]') as HTMLInputElement).value).toBe("");
  });
});
