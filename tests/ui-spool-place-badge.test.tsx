// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PlaceBadge, type SpoolRow } from "@/components/catalog-page/spools-table";
import { I18nProvider } from "@/i18n/client";
import { tFor } from "@/i18n/core";

// The place badge of the catalog's spool table: a spool in a bag or in a slot says so, a place text that is not a place of the tree
// says it is not in the place tree, and a spool in any other kind of place, or with no place text at all, shows nothing extra.

const t = tFor("en");
type Spool = SpoolRow["s"];
const spool = (location: string | null, locationId: number | null, locationKind: Spool["locationKind"]) =>
  ({ location, locationId, locationKind }) as unknown as Spool;

const renderBadge = (s: Spool) =>
  render(
    <I18nProvider locale="en">
      <PlaceBadge s={s} t={t} />
    </I18nProvider>,
  );

afterEach(() => cleanup());

describe("the place badge of a spool", () => {
  it("says a spool in a bag is in a bag", () => {
    renderBadge(spool("Bag 0001", 3, "vacbag"));
    expect(screen.getByText("In a bag")).toBeTruthy();
  });

  it("says a spool in a slot is in a slot", () => {
    renderBadge(spool("Slot A1", 4, "slot"));
    expect(screen.getByText("In a slot")).toBeTruthy();
  });

  it("says a place text that is not a place of the tree is not in the place tree", () => {
    renderBadge(spool("Drawer", null, null));
    expect(screen.getByText("Not in the place tree")).toBeTruthy();
  });

  it("shows nothing for a spool with no place text at all", () => {
    const { container } = renderBadge(spool(null, null, null));
    expect(container.textContent).toBe("");
  });

  it("shows nothing for a spool in any other kind of place", () => {
    const { container } = renderBadge(spool("Shelf 2", 5, "shelf"));
    expect(container.textContent).toBe("");
  });
});
