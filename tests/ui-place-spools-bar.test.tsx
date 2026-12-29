// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SpoolCheck } from "@/components/catalog-page/spool-selection";
import { PlaceSpoolsSelection } from "@/components/locations/place-spools-selection";
import { I18nProvider } from "@/i18n/client";

// The spool list of the Locations page: the ticks of its rows, and the bar that counts them for the move. The server action is not
// run here: the module is replaced.

vi.mock("@/app/spool-bulk-actions", () => ({
  moveSpoolsBulkAction: vi.fn(async () => ({ errors: [] })),
}));
vi.mock("@/app/location-actions", () => ({ createLocationAction: vi.fn(async () => ({ errors: [] })) }));

const ROWS = [
  { id: 1, code: "FC-0001" },
  { id: 2, code: "FC-0002" },
];

function renderList(resetKey = "") {
  return render(
    <I18nProvider locale="en">
      <PlaceSpoolsSelection rows={ROWS} places={[]} returnTo="/locations?id=3&page=1" startPlaceId={3} resetKey={resetKey}>
        <table>
          <tbody>
            {ROWS.map((r) => (
              <tr key={r.id}>
                <td>
                  <SpoolCheck id={r.id} code={r.code} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </PlaceSpoolsSelection>
    </I18nProvider>,
  );
}

afterEach(() => cleanup());

describe("the spool list of the Locations page", () => {
  it("offers no move while nothing is ticked", () => {
    renderList();
    expect(screen.queryByRole("button", { name: /Move the ticked/ })).toBeNull();
  });

  it("counts the ticked spools on the move button", () => {
    renderList();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select FC-0001" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select FC-0002" }));
    expect(screen.getByRole("button", { name: "Move the ticked (2)" })).toBeTruthy();
  });

  it("sends the ticked codes with the form", () => {
    const { container } = renderList();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select FC-0002" }));
    const codes = container.querySelector('input[name="codes"]') as HTMLInputElement;
    expect(JSON.parse(codes.value)).toEqual(["FC-0002"]);
  });
});
