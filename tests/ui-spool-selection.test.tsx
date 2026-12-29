// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SelectAllCheck, SelectionBar, SpoolCheck, SpoolSelectionProvider } from "@/components/catalog-page/spool-selection";
import { I18nProvider } from "@/i18n/client";

// The catalog's spool table ticks spools: one box per row, a header box for the page, and a bar that counts them and clears them.
// The table is not a form, so the selection is only in the page's client state; these checks run the real boxes and the bar.

const ROWS = [
  { id: 1, code: "FC-0001" },
  { id: 2, code: "FC-0002" },
];

function Table() {
  return (
    <>
      <SelectionBar />
      <table>
        <thead>
          <tr>
            <th>
              <SelectAllCheck visible={ROWS.map((r) => r.id)} />
            </th>
          </tr>
        </thead>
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
    </>
  );
}

const renderTable = () =>
  render(
    <I18nProvider locale="en">
      <SpoolSelectionProvider>
        <Table />
      </SpoolSelectionProvider>
    </I18nProvider>,
  );

const rowBox = (code: string) => screen.getByRole("checkbox", { name: `Select ${code}` }) as HTMLInputElement;
const pageBox = () => screen.getByRole("checkbox", { name: "Select all spools on this page" }) as HTMLInputElement;

afterEach(() => cleanup());

describe("the catalog's spool selection", () => {
  it("shows no bar while nothing is ticked, and a row box ticks its spool and counts it", () => {
    renderTable();
    expect(screen.queryByRole("region", { name: "Selected spools" })).toBeNull();
    fireEvent.click(rowBox("FC-0001"));
    expect(rowBox("FC-0001").checked).toBe(true);
    expect(rowBox("FC-0002").checked).toBe(false);
    expect(screen.getByText("Selected: 1")).toBeTruthy();
    // the header box ticks the page only: the bar says so in plain words, as the merge bar does
    expect(screen.getByText("The ticks cover this page only.")).toBeTruthy();
  });

  it("the header box ticks every spool of the page, shows the mixed state for some, and clears them all", () => {
    renderTable();
    fireEvent.click(rowBox("FC-0002"));
    expect(pageBox().checked).toBe(false);
    expect(pageBox().indeterminate).toBe(true);

    fireEvent.click(pageBox());
    expect(rowBox("FC-0001").checked).toBe(true);
    expect(rowBox("FC-0002").checked).toBe(true);
    expect(pageBox().checked).toBe(true);
    expect(pageBox().indeterminate).toBe(false);
    expect(screen.getByText("Selected: 2")).toBeTruthy();

    fireEvent.click(pageBox());
    expect(screen.queryByRole("region", { name: "Selected spools" })).toBeNull();
  });

  it("the clear button unticks everything and hides the bar", () => {
    renderTable();
    fireEvent.click(rowBox("FC-0001"));
    fireEvent.click(rowBox("FC-0002"));
    fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));
    expect(rowBox("FC-0001").checked).toBe(false);
    expect(rowBox("FC-0002").checked).toBe(false);
    expect(screen.queryByRole("region", { name: "Selected spools" })).toBeNull();
  });
});
