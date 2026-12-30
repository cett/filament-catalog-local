// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type BagDefaults, SpoolBulkButtons } from "@/components/catalog-page/spool-bulk";
import { SelectionBar, SpoolCheck, SpoolSelectionProvider } from "@/components/catalog-page/spool-selection";
import type { SpoolRow } from "@/components/catalog-page/spools-table";
import { I18nProvider } from "@/i18n/client";

// The bulk buttons of the selection bar: they show for what is ticked ("Open bags" only when a ticked spool is in a bag), and each one
// opens its dialog. The server actions are not run here: the module is replaced, the dialogs are only looked at.

vi.mock("@/app/spool-bulk-actions", () => ({
  moveSpoolsBulkAction: vi.fn(async () => ({ errors: [] })),
  bagSpoolsBulkAction: vi.fn(async () => ({ errors: [] })),
  openBagsBulkAction: vi.fn(async () => ({ errors: [] })),
}));
vi.mock("@/app/location-actions", () => ({ createLocationAction: vi.fn(async () => ({ errors: [] })) }));

const row = (id: number, code: string, location: string | null, locationId: number | null, locationKind: string | null): SpoolRow =>
  ({ s: { id, code, location, locationId, locationKind }, p: {} }) as unknown as SpoolRow;

const ROWS = [row(1, "FC-0001", "Shelf", 5, "shelf"), row(2, "FC-0002", "Bag 0001", 9, "vacbag")];

function Table({ bagDefaults }: { bagDefaults?: BagDefaults } = {}) {
  return (
    <SpoolSelectionProvider>
      <SelectionBar>
        <SpoolBulkButtons rows={ROWS} places={[]} returnTo="/catalog?view=spools" bagDefaults={bagDefaults} />
      </SelectionBar>
      <table>
        <tbody>
          {ROWS.map((r) => (
            <tr key={r.s.id}>
              <td>
                <SpoolCheck id={r.s.id} code={r.s.code} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </SpoolSelectionProvider>
  );
}

const renderTable = (bagDefaults?: BagDefaults) =>
  render(
    <I18nProvider locale="en">
      <Table bagDefaults={bagDefaults} />
    </I18nProvider>,
  );

const tick = (code: string) => fireEvent.click(screen.getByRole("checkbox", { name: `Select ${code}` }));
const button = (name: string) => screen.queryByRole("button", { name });
/** opens the bag dialog for the ticked spools, and returns it */
const openBag = () => {
  fireEvent.click(button("Into a bag")!);
  return screen.getByRole("dialog", { name: "Into a bag (1 spool)" });
};

afterEach(() => cleanup());

describe("the bulk buttons of the selection bar", () => {
  it("shows no bulk button while nothing is ticked", () => {
    renderTable();
    expect(button("Move")).toBeNull();
    expect(button("Into a bag")).toBeNull();
  });

  it("shows move and into-a-bag for a spool that is not in a bag, and no open-bags", () => {
    renderTable();
    tick("FC-0001");
    expect(button("Move")).not.toBeNull();
    expect(button("Into a bag")).not.toBeNull();
    expect(button("Open bags")).toBeNull();
  });

  it("shows open-bags once a ticked spool is in a bag", () => {
    renderTable();
    tick("FC-0002");
    expect(button("Open bags")).not.toBeNull();
  });

  it("links to the labels of exactly the ticked spools, in the table's order", () => {
    renderTable();
    const link = () => screen.queryByRole("link", { name: "Labels" });
    expect(link()).toBeNull();
    tick("FC-0002");
    expect(link()!.getAttribute("href")).toBe("/locations/labels?spool=FC-0002");
    tick("FC-0001");
    expect(link()!.getAttribute("href")).toBe("/locations/labels?spool=FC-0001&spool=FC-0002");
    tick("FC-0002");
    expect(link()!.getAttribute("href")).toBe("/locations/labels?spool=FC-0001");
  });

  it("opens the move dialog with the ticked count in its title", () => {
    renderTable();
    tick("FC-0001");
    tick("FC-0002");
    fireEvent.click(button("Move")!);
    expect(screen.getByRole("dialog", { name: "Move (2 spools)" })).toBeTruthy();
  });

  it("opens the bag dialog with the ticked count in its title", () => {
    renderTable();
    tick("FC-0001");
    fireEvent.click(button("Into a bag")!);
    expect(screen.getByRole("dialog", { name: "Into a bag (1 spool)" })).toBeTruthy();
  });
});

describe("the bag dialog starts with the place the domain would pick, and a default name", () => {
  // what the server reads for the page: FC-0001 would go under place 7, FC-0002 (in a bag) under place 3
  const defaults: BagDefaults = {
    parents: new Map([
      [1, 7],
      [2, 3],
    ]),
    names: new Map<number | null, string>([
      [7, "Bag 0002"],
      [3, "Bag 0003"],
    ]),
  };
  it("sends the domain's place from the start, and fills the default name under it", () => {
    renderTable(defaults);
    tick("FC-0001");
    const dialog = openBag();
    expect((dialog.querySelector('input[name="parentId"]') as HTMLInputElement).value).toBe("7");
    expect((dialog.querySelector('input[name="name"]') as HTMLInputElement).value).toBe("Bag 0002");
  });

  it("a spool in a bag starts under the bag's parent, not under the bag", () => {
    renderTable(defaults);
    tick("FC-0002");
    const dialog = openBag();
    expect((dialog.querySelector('input[name="parentId"]') as HTMLInputElement).value).toBe("3");
  });

  it("without a read from the server the start is the spool's own place", () => {
    renderTable();
    tick("FC-0001");
    const dialog = openBag();
    expect((dialog.querySelector('input[name="parentId"]') as HTMLInputElement).value).toBe("5");
    expect((dialog.querySelector('input[name="name"]') as HTMLInputElement).value).toBe("");
  });

  it("a name the user typed is kept", () => {
    renderTable(defaults);
    tick("FC-0001");
    const dialog = openBag();
    const name = dialog.querySelector('input[name="name"]') as HTMLInputElement;
    fireEvent.change(name, { target: { value: "Kedvenc" } });
    expect(name.value).toBe("Kedvenc");
  });

  it("a typed name is kept when the place is changed after it, and the default follows only an untouched name", () => {
    renderTable(defaults);
    tick("FC-0001");
    const dialog = openBag();
    const name = dialog.querySelector('input[name="name"]') as HTMLInputElement;
    expect(name.value).toBe("Bag 0002");
    fireEvent.click(within(dialog).getAllByRole("button")[0]);
    fireEvent.click(screen.getByRole("button", { name: "No place" }));
    // the fixture has no default for the top level: an untouched name follows the place, so it is empty there
    expect(name.value).toBe("");
    fireEvent.change(name, { target: { value: "Kedvenc" } });
    fireEvent.click(within(dialog).getAllByRole("button")[0]);
    fireEvent.click(screen.getByRole("button", { name: "No place" }));
    expect(name.value).toBe("Kedvenc");
  });
});

describe("the move and bag dialogs show the codes they act on, and the bag dialog says what a bag is", () => {
  it("the move dialog lists the ticked codes", () => {
    renderTable();
    tick("FC-0001");
    tick("FC-0002");
    fireEvent.click(button("Move")!);
    expect(screen.getByRole("dialog", { name: "Move (2 spools)" }).textContent).toContain("Spools: FC-0001, FC-0002");
  });

  it("the bag dialog says that the spools go into a bag, which is a place of its own", () => {
    renderTable();
    tick("FC-0001");
    expect(openBag().textContent).toContain("The ticked spools go into one bag. The bag is a place of its own");
  });
});

describe("the open-bags dialog names every spool of each bag and where it goes", () => {
  it("lists the unticked spools of the bag too, and the place the spools go to", () => {
    const bagOf = new Map([[2, { bagId: 9, name: "Bag 0001", parentId: 3, since: null, days: null, mates: ["FC-0005"] }]]);
    const places = [{ id: 3, parentId: null, name: "Shelf", kind: "shelf", path: "Shelf", spoolsDirect: 0, spoolsTotal: 0 }];
    render(
      <I18nProvider locale="en">
        <SpoolSelectionProvider>
          <SelectionBar>
            <SpoolBulkButtons rows={ROWS} places={places as never} bagOf={bagOf} returnTo="/catalog?view=spools" />
          </SelectionBar>
          <table>
            <tbody>
              {ROWS.map((r) => (
                <tr key={r.s.id}>
                  <td>
                    <SpoolCheck id={r.s.id} code={r.s.code} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </SpoolSelectionProvider>
      </I18nProvider>,
    );
    tick("FC-0002");
    fireEvent.click(button("Open bags")!);
    const dialog = screen.getByRole("dialog", { name: "Open bags" });
    expect(within(dialog).getByText("FC-0002")).toBeTruthy();
    expect(within(dialog).getByText("FC-0005")).toBeTruthy();
    expect(within(dialog).getByText("Goes to: Shelf")).toBeTruthy();
  });
});

describe("the existing-bag picker shows how many spools each bag holds", () => {
  it("names the count next to each bag", () => {
    const bagPlaces = [{ id: 9, parentId: null, name: "Bag 0001", kind: "vacbag", path: "Bag 0001", spoolsDirect: 2, spoolsTotal: 2 }];
    render(
      <I18nProvider locale="en">
        <SpoolSelectionProvider>
          <SelectionBar>
            <SpoolBulkButtons rows={ROWS} places={bagPlaces as never} returnTo="/catalog?view=spools" />
          </SelectionBar>
          <table>
            <tbody>
              {ROWS.map((r) => (
                <tr key={r.s.id}>
                  <td>
                    <SpoolCheck id={r.s.id} code={r.s.code} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </SpoolSelectionProvider>
      </I18nProvider>,
    );
    tick("FC-0001");
    fireEvent.click(button("Into a bag")!);
    const dialog = screen.getByRole("dialog", { name: "Into a bag (1 spool)" });
    fireEvent.click(within(dialog).getByRole("radio", { name: "Existing bag" }));
    expect(within(dialog).getByRole("option", { name: "Bag 0001 (2 spools)" })).toBeTruthy();
  });
});

describe("a successful bulk send closes its dialog and clears the ticks", () => {
  it("closes the move dialog once the send has gone through without errors", async () => {
    renderTable();
    tick("FC-0001");
    fireEvent.click(button("Move")!);
    const dialog = screen.getByRole("dialog", { name: "Move (1 spool)" });
    fireEvent.click(within(dialog).getByRole("button", { name: /No place set/ }));
    fireEvent.click(screen.getByRole("button", { name: "No place" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Move" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Move (1 spool)" })).toBeNull());
    expect(button("Clear selection")).toBeNull();
  });
});

describe("the move dialog sends nothing until the user has picked a place", () => {
  it("keeps its move button off at the start, and 'No place' is a pick that turns it on", () => {
    renderTable();
    tick("FC-0001");
    fireEvent.click(button("Move")!);
    const dialog = screen.getByRole("dialog", { name: "Move (1 spool)" });
    const submit = within(dialog).getByRole("button", { name: "Move" }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.click(within(dialog).getByRole("button", { name: /No place set/ }));
    fireEvent.click(screen.getByRole("button", { name: "No place" }));
    expect(submit.disabled).toBe(false);
  });
});
