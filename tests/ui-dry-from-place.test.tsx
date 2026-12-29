// @vitest-environment jsdom
import { act, fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DryFromPlace } from "@/components/dry-from-place";
import { tFor } from "@/i18n/core";
import type { DryFormState } from "@/lib/form-state";
import type { DryFromView, DrySpool } from "@/server/dryer-view";
import { renderLocalized } from "./ui-helpers";

// The drying section of the equipment page: what is ticked and offered at the start, what it warns about, when the save
// is off, and what the save sends.

const actions = vi.hoisted(() => ({ dry: vi.fn() }));
vi.mock("@/app/equipment-actions", () => ({ dryAtPlaceAction: actions.dry }));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));

const t = tFor("en");
const TODAY = "2026-06-15";

const spool = (n: number, material: string, tempC: number | null, hours: number | null): DrySpool => ({
  code: `FC-${String(n).padStart(4, "0")}`,
  name: `Acme · ${material}`,
  colorHex: null,
  material,
  where: "Unit",
  tempC,
  hours,
});
const SPOOLS = [spool(1, "PLA", 45, 4), spool(2, "PETG", 65, 6), spool(3, "PA", 80, 12), spool(4, "TPU", null, null)];
const view = (over: Partial<NonNullable<DryFromView["selected"]>> = {}, spools = SPOOLS): DryFromView => ({
  places: [
    { id: 1, path: "Unit", dryerId: 1, dryerName: "DEMO Dryer" },
    { id: 2, path: "Box", dryerId: 2, dryerName: null },
  ],
  selected: { id: 1, maxC: 70, capacity: 4, inside: ["FC-0001", "FC-0002"], ...over },
  spools,
});

beforeEach(() => {
  actions.dry.mockReset().mockImplementation(async (): Promise<DryFormState> => ({ errors: [], done: "Recorded." }));
});

const show = (v: DryFromView = view()) => renderLocalized(<DryFromPlace view={v} today={TODAY} />, "en");
const field = (name: string) => document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
const set = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const ticked = () => [...document.querySelectorAll<HTMLInputElement>('input[name="code"]:checked')].map((i) => i.value);
const tick = (code: string) => fireEvent.click(document.querySelector<HTMLInputElement>(`input[value="${code}"]`)!);
const add = (code: string) => fireEvent.click(screen.getByRole("button", { name: t("dryFrom.addOne", { code }) }));
const save = () => document.querySelector<HTMLButtonElement>('button[type="submit"]')!;
const warnings = () => screen.queryAllByRole("status").map((n) => n.textContent);
const submit = async () => {
  await act(async () => {
    fireEvent.submit(document.querySelector("form")!);
  });
};

describe("drying from a place", () => {
  it("starts with the spools of the place ticked, the gentlest temperature and the longest time", () => {
    show();
    expect(ticked()).toEqual(["FC-0001", "FC-0002"]);
    expect(field("dryTempC").value).toBe("45");
    expect(field("dryHours").value).toBe("6");
    expect(field("at").value).toBe(TODAY);
    expect(warnings()).toEqual([t("dryFrom.mixed")]);
    expect(save().disabled).toBe(false);
    expect(save().textContent).toBe(t("dryFrom.save", { count: 2 }));
    // one chip per bound place, the chosen one marked, an unnamed dryer called so
    const chips = within(screen.getByRole("navigation", { name: t("dryFrom.places") })).getAllByRole("link");
    expect(chips.map((c) => [c.getAttribute("href"), c.getAttribute("aria-current"), c.textContent])).toEqual([
      ["/equipment?place=1", "page", "Unit (DEMO Dryer)"],
      ["/equipment?place=2", null, `Box (${t("equipment.dryer.unnamed")})`],
    ]);
  });

  it("shows nothing while no place is bound to a dryer", () => {
    const { container } = show({ places: [], selected: null, spools: [] });
    expect(container.textContent).toBe("");
  });

  it("offers anew for the ticked spools, and warns: capped to the dryer, over capacity, no temperature", () => {
    show(view({ capacity: 1 }));
    add("FC-0003");
    add("FC-0004");
    expect(ticked()).toEqual(["FC-0001", "FC-0002", "FC-0003", "FC-0004"]);
    expect(warnings()).toEqual([t("dryFrom.capacity", { count: 4, capacity: 1 }), t("dryFrom.mixed"), t("dryFrom.noTemp", { count: 1 })]);
    tick("FC-0001");
    tick("FC-0002");
    // only the PA and the one with no temperature are left: 80 is more than the dryer reaches
    expect(field("dryTempC").value).toBe("70");
    expect(field("dryHours").value).toBe("12");
    expect(warnings()).toContain(t("dryFrom.capped", { max: 70 }));
    expect(save().disabled).toBe(false);
  });

  it("keeps what was typed when the ticks change, and goes back to the suggestion on demand", () => {
    show();
    const reset = screen.getByRole<HTMLButtonElement>("button", { name: t("dryFrom.reset") });
    expect(reset.disabled).toBe(true);
    set("dryTempC", "50");
    tick("FC-0001");
    expect(field("dryTempC").value).toBe("50");
    fireEvent.click(reset);
    expect(field("dryTempC").value).toBe("65");
  });

  it("is off above the maximum of the dryer, for a day to come, with nothing ticked and with no value", () => {
    show();
    set("dryTempC", "70,5");
    expect(screen.getByRole("alert").textContent).toContain(t("dryFrom.tooHot", { max: 70 }));
    expect(save().disabled).toBe(true);
    set("dryTempC", "70");
    expect(save().disabled).toBe(false);

    set("at", "2026-06-16");
    expect(screen.getByRole("alert").textContent).toContain(t("location.error.dryFuture"));
    expect(save().disabled).toBe(true);
    set("at", "2026-06-10");
    expect(warnings()).toContain(t("dryFrom.past", { date: "2026-06-10" }));
    expect(save().disabled).toBe(false);

    set("dryHours", "");
    expect(save().disabled).toBe(true);
    set("dryHours", "4");
    tick("FC-0001");
    tick("FC-0002");
    expect(save().disabled).toBe(true);
  });

  it("is off with more than 50 spools ticked", () => {
    const many = Array.from({ length: 51 }, (_, i) => spool(i + 1, "PLA", 45, 4));
    show(view({ capacity: null, inside: many.map((s) => s.code) }, many));
    expect(screen.getByRole("alert").textContent).toContain(t("location.error.dryCount", { count: 51, max: 50 }));
    expect(save().disabled).toBe(true);
    tick("FC-0001");
    expect(save().disabled).toBe(false);
  });

  it("searches the spools of elsewhere by code, name or material, and Enter records nothing", () => {
    show();
    const search = screen.getByRole<HTMLInputElement>("searchbox");
    fireEvent.change(search, { target: { value: "tpu" } });
    expect(screen.queryByRole("button", { name: t("dryFrom.addOne", { code: "FC-0003" }) })).toBeNull();
    expect(screen.getByRole("button", { name: t("dryFrom.addOne", { code: "FC-0004" }) })).toBeTruthy();
    // jsdom submits no form on Enter: what is checked is that the default is stopped
    expect(fireEvent.keyDown(search, { key: "Enter" })).toBe(false);
    fireEvent.change(search, { target: { value: "zzz" } });
    expect(document.body.textContent).toContain(t("dryFrom.noMatch"));
    fireEvent.change(search, { target: { value: "" } });
    add("FC-0003");
    add("FC-0004");
    expect(document.body.textContent).toContain(t("dryFrom.allListed"));
  });

  it("sends the place, the ticked codes and the values, and says what was recorded", async () => {
    show();
    tick("FC-0002");
    set("note", "after a humid week");
    await submit();
    const fd = actions.dry.mock.calls[0][1] as FormData;
    expect(fd.getAll("code")).toEqual(["FC-0001"]);
    expect(Object.fromEntries(["placeId", "dryTempC", "dryHours", "at", "note"].map((k) => [k, fd.get(k)]))).toEqual({
      placeId: "1",
      dryTempC: "45",
      dryHours: "4",
      at: TODAY,
      note: "after a humid week",
    });
    expect(warnings()).toContain("Recorded.");
  });

  it("cannot record the same drying twice: off after a save until a tick or a field changes", async () => {
    show();
    await submit();
    expect(save().disabled).toBe(true);

    // each of the five things a drying is made of turns the save on again
    tick("FC-0002");
    expect(save().disabled).toBe(false);
    tick("FC-0002");
    expect(save().disabled).toBe(true);
    for (const [name, other] of [
      ["dryTempC", "50"],
      ["dryHours", "8"],
      ["at", "2026-06-14"],
      ["note", "second round"],
    ] as const) {
      const before = field(name).value;
      set(name, other);
      expect(save().disabled, name).toBe(false);
      set(name, before);
      expect(save().disabled, name).toBe(true);
    }
  });

  it("stays off for a recorded drying after a later one is refused", async () => {
    show();
    await submit();
    actions.dry.mockImplementation(async (): Promise<DryFormState> => ({ errors: ["No."] }));
    set("note", "other");
    await submit();
    expect(save().disabled).toBe(false);
    set("note", "");
    expect(save().disabled).toBe(true);
  });

  it("a refusal is shown and what was put together stays", async () => {
    actions.dry.mockImplementation(async (): Promise<DryFormState> => ({ errors: ["No."] }));
    show();
    add("FC-0003");
    set("note", "kept");
    await submit();
    expect(screen.getByRole("alert").textContent).toContain("No.");
    expect(ticked()).toEqual(["FC-0001", "FC-0002", "FC-0003"]);
    expect(field("note").value).toBe("kept");
  });
});
