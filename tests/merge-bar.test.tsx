// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MergeBar, type MergeRow } from "@/components/merge-bar";
import { I18nProvider } from "@/i18n/client";
import { tFor } from "@/i18n/core";
import { makeFormat } from "@/lib/format";

// The merge bar: the count of ticked prints, the dialog's default kept print, and its preview (grams, spools, cost, printer).
// Neutral fixtures only.
const t = tFor("en");
const f = makeFormat("en");

const alpha: MergeRow = {
  id: 1,
  label: "Alpha",
  unnamed: false,
  at: "2026-01-02",
  usedG: 10,
  cost: { amount: 5, currency: "EUR" },
  printerProfileId: 7,
  printerName: "Printer A",
  spools: [{ id: 1, code: "S-1" }],
};
const beta: MergeRow = {
  id: 2,
  label: "Beta",
  unnamed: false,
  at: "2026-01-01",
  usedG: 2.5,
  cost: { amount: 1, currency: "EUR" },
  printerProfileId: 7,
  printerName: "Printer A",
  spools: [
    { id: 1, code: "S-1" },
    { id: 2, code: "S-2" },
  ],
};

function mount(rows: MergeRow[]) {
  return render(
    <I18nProvider locale="en">
      <MergeBar action={async () => {}} rows={rows}>
        {rows.map((r) => (
          <label key={r.id}>
            <input type="checkbox" name="ids" value={r.id} aria-label={r.label} />
            {r.label}
          </label>
        ))}
      </MergeBar>
    </I18nProvider>,
  );
}
const tick = (label: string) => fireEvent.click(screen.getByRole("checkbox", { name: label }));
const openButton = () => screen.getByRole("button", { name: t("prints.merge.open") }) as HTMLButtonElement;

afterEach(cleanup);

describe("the merge bar counts the ticked prints", () => {
  it("none or one ticked: the open button is disabled and asks for one more", () => {
    mount([alpha, beta]);
    expect(openButton().disabled).toBe(true);
    expect(screen.getByText(t("prints.merge.pickMore"), { exact: false })).toBeTruthy();
    tick("Alpha");
    expect(openButton().disabled).toBe(true);
  });

  it("two ticked: the button opens the dialog and says how many are ticked", () => {
    mount([alpha, beta]);
    tick("Alpha");
    tick("Beta");
    expect(openButton().disabled).toBe(false);
    expect(screen.getByText(t("prints.merge.count", { count: "2" }), { exact: false })).toBeTruthy();
    fireEvent.click(openButton());
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getAllByRole("radio")).toHaveLength(2);
  });
});

describe("the dialog's default kept print and its preview", () => {
  it("keeps the earliest print by default and previews the sums of the ticked rows", () => {
    mount([alpha, beta]);
    tick("Alpha");
    tick("Beta");
    fireEvent.click(openButton());
    // Beta is the earlier date, so it is the default kept print
    expect((screen.getByRole("radio", { name: /Beta/ }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole("radio", { name: /Alpha/ }) as HTMLInputElement).checked).toBe(false);
    expect(screen.getByText(f.num(12.5, 1) + " g")).toBeTruthy();
    expect(screen.getByText("S-1, S-2")).toBeTruthy();
    expect(screen.getByText(f.money(6, "EUR"))).toBeTruthy();
    expect(screen.getByText("Printer A")).toBeTruthy();
  });

  it("warns when the ticked prints were made on different printers", () => {
    mount([alpha, { ...beta, printerProfileId: 8, printerName: "Printer B" }]);
    tick("Alpha");
    tick("Beta");
    fireEvent.click(openButton());
    expect(screen.getByText(t("prints.merge.printer"))).toBeTruthy();
  });
});
