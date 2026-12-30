// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SpoolBagActions } from "@/components/filament-page/spool-bag-actions";
import { I18nProvider } from "@/i18n/client";

// The bag buttons of one spool card. Only a sealed or open spool goes into a bag: an empty or discarded one offers no "Into a bag"
// (the move stays). The server action is not run here: the module is replaced.

vi.mock("@/app/spool-bulk-actions", () => ({
  moveSpoolsBulkAction: vi.fn(async () => ({ errors: [] })),
}));

afterEach(() => cleanup());

const renderCard = (bagable: boolean) =>
  render(
    <I18nProvider locale="en">
      <SpoolBagActions code="FC-0003" spoolId={3} bag={null} places={[]} returnTo="/filaments/1" bagable={bagable} />
    </I18nProvider>,
  );

describe("the bag buttons of a spool card", () => {
  it("offers into-a-bag for a sealed or open spool", () => {
    renderCard(true);
    expect(screen.queryByRole("button", { name: "Into a bag" })).not.toBeNull();
  });

  it("offers no into-a-bag for an empty or discarded spool, but still the move", () => {
    renderCard(false);
    expect(screen.queryByRole("button", { name: "Into a bag" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Move" })).not.toBeNull();
  });
});
