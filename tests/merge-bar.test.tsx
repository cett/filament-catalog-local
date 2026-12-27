// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MergeBar, SelectAll, type MergeRow } from "@/components/merge-bar";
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

/** What the project buttons sent: the mode, the ticked ids and the typed text. */
let sent: [string, string[], string][] = [];
const projectAction = async (mode: "set" | "clear", fd: FormData) => {
  sent.push([mode, fd.getAll("ids").map(String), String(fd.get("setProject"))]);
};

function tree(rows: MergeRow[], withSelectAll = false) {
  return (
    <I18nProvider locale="en">
      <MergeBar action={async () => {}} projectAction={projectAction} rows={rows}>
        {withSelectAll ? <SelectAll label="all on this page" /> : null}
        {rows.map((r) => (
          <label key={r.id}>
            <input type="checkbox" name="ids" value={r.id} aria-label={r.label} />
            {r.label}
          </label>
        ))}
      </MergeBar>
    </I18nProvider>
  );
}
function mount(rows: MergeRow[], withSelectAll = false) {
  return render(tree(rows, withSelectAll));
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

const gamma: MergeRow = { ...alpha, id: 3, label: "Gamma", at: "2026-02-01" };
const delta: MergeRow = { ...beta, id: 4, label: "Delta", at: "2026-02-02" };

describe("the count follows the rows on the page", () => {
  it("F1: after the page changes, the ticks of the old page are not counted", () => {
    const view = mount([alpha, beta]);
    tick("Alpha");
    tick("Beta");
    expect(openButton().disabled).toBe(false);
    // the next page: new rows, new boxes, none ticked
    view.rerender(tree([gamma, delta]));
    expect(openButton().disabled).toBe(true);
    expect(screen.getByText(t("prints.merge.pickMore"), { exact: false })).toBeTruthy();
  });

  it("the header checkbox ticks every print on the page, the count follows, and unticking clears it", () => {
    mount([alpha, beta], true);
    const all = screen.getByRole("checkbox", { name: "all on this page" });
    fireEvent.click(all);
    expect(screen.getByText(t("prints.merge.count", { count: "2" }), { exact: false })).toBeTruthy();
    expect(openButton().disabled).toBe(false);
    fireEvent.click(all);
    expect(screen.getByText(t("prints.merge.pickMore"), { exact: false })).toBeTruthy();
    expect(openButton().disabled).toBe(true);
  });
});

describe("the project of the ticked prints", () => {
  const button = (key: "prints.project.set" | "prints.project.clear") =>
    screen.getByRole("button", { name: t(key) }) as HTMLButtonElement;

  it("works from one ticked print on", () => {
    mount([alpha, beta]);
    expect(button("prints.project.set").disabled).toBe(true);
    expect(button("prints.project.clear").disabled).toBe(true);
    tick("Alpha");
    expect(button("prints.project.set").disabled).toBe(false);
    expect(button("prints.project.clear").disabled).toBe(false);
  });

  it("sends the ticked ids and the text, and each button its own mode", async () => {
    sent = [];
    mount([alpha, beta]);
    tick("Beta");
    fireEvent.change(screen.getByLabelText(t("prints.project.bulk")), { target: { value: "Garage" } });
    await act(async () => void fireEvent.click(button("prints.project.set")));
    // React resets the form after an action: the print is ticked again for the second button
    tick("Alpha");
    await act(async () => void fireEvent.click(button("prints.project.clear")));
    expect(sent.map(([mode]) => mode)).toEqual(["set", "clear"]);
    expect(sent[0]).toEqual(["set", ["2"], "Garage"]);
  });

  it("leaves Merge as the first submit button of the open dialog, so Enter there merges", () => {
    const view = mount([alpha, beta]);
    tick("Alpha");
    tick("Beta");
    fireEvent.click(openButton());
    expect(view.container.querySelector('button[type="submit"]')?.textContent).toBe(t("prints.merge.button"));
  });
});

describe("the dialog's other rules", () => {
  it("Cancel closes the dialog and keeps the ticks", () => {
    mount([alpha, beta]);
    tick("Alpha");
    tick("Beta");
    fireEvent.click(openButton());
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t("prints.merge.cancel") }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText(t("prints.merge.count", { count: "2" }), { exact: false })).toBeTruthy();
  });

  it("prints in two currencies: the total is unknown, not a sum", () => {
    mount([alpha, { ...beta, cost: { amount: 1, currency: "HUF" } }]);
    tick("Alpha");
    tick("Beta");
    fireEvent.click(openButton());
    expect(screen.getByText(t("prints.cost.unknown"))).toBeTruthy();
  });

  it("a print with no known cost: the total is unknown, not zero", () => {
    mount([alpha, { ...beta, cost: null }]);
    tick("Alpha");
    tick("Beta");
    fireEvent.click(openButton());
    expect(screen.getByText(t("prints.cost.unknown"))).toBeTruthy();
  });

  it("a named print is the default kept one, even when an unnamed one is earlier", () => {
    mount([
      { ...alpha, unnamed: true, at: "2026-01-01" },
      { ...beta, unnamed: false, at: "2026-01-03" },
    ]);
    tick("Alpha");
    tick("Beta");
    fireEvent.click(openButton());
    expect((screen.getByRole("radio", { name: /Beta/ }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole("radio", { name: /Alpha/ }) as HTMLInputElement).checked).toBe(false);
  });
});
