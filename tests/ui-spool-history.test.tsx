// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SpoolHistoryList, type HistoryRow } from "@/components/filament-page/spool-history";
import { I18nProvider } from "@/i18n/client";
import { tFor } from "@/i18n/core";

// The history list of a spool card: its moves and its events in one list, and the filter that chooses which rows show. The rows are
// built on the server; here they are given as plain markup, so the test reads what the list shows and what the filter hides.

const t = tFor("en");
const labels = {
  show: t("spool.history.filter.label"),
  all: t("spool.history.filter.all"),
  move: t("spool.history.filter.move"),
  event: t("spool.history.filter.event"),
  empty: t("spool.history.empty"),
};

const rows: HistoryRow[] = [
  { kind: "move", key: "move-2", node: <span>Shelf A → Shelf B</span> },
  { kind: "event", key: "event-1", node: <span>measure 450 g</span> },
  { kind: "move", key: "move-1", node: <span>no place → Shelf A</span> },
];

const shown = () =>
  within(screen.getByRole("list"))
    .getAllByRole("listitem")
    .map((li) => li.textContent);

afterEach(() => cleanup());

describe("SpoolHistoryList", () => {
  it("shows every row at first, in the order it was given", () => {
    render(
      <I18nProvider locale="en">
        <SpoolHistoryList rows={rows} labels={labels} />
      </I18nProvider>,
    );
    expect(shown()).toEqual(["Shelf A → Shelf B", "measure 450 g", "no place → Shelf A"]);
    expect(screen.getByRole("button", { name: labels.all }).getAttribute("aria-pressed")).toBe("true");
  });

  it("the filter shows only the moves, only the events, or all of them again, and keeps the rows as they are", () => {
    render(
      <I18nProvider locale="en">
        <SpoolHistoryList rows={rows} labels={labels} />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: labels.move }));
    expect(shown()).toEqual(["Shelf A → Shelf B", "no place → Shelf A"]);
    expect(screen.getByRole("button", { name: labels.move }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: labels.event }));
    expect(shown()).toEqual(["measure 450 g"]);

    fireEvent.click(screen.getByRole("button", { name: labels.all }));
    expect(shown()).toEqual(["Shelf A → Shelf B", "measure 450 g", "no place → Shelf A"]);
  });

  it("says so when the chosen kind has no rows", () => {
    render(
      <I18nProvider locale="en">
        <SpoolHistoryList rows={rows.filter((r) => r.kind === "event")} labels={labels} />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: labels.move }));
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.getByText(labels.empty)).toBeTruthy();
  });
});
