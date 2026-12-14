// Renders every call site the UI templates (Field, Select, Disclosure, DataTable, Dialog) will replace and returns the
// markup of each, keyed by a name. The literal expectations live in ui-r4-pins.test.tsx; this module only produces the
// "actual" side, so the same renders can be compared before and after a call site moves. It does not mock anything: the
// test file that imports it provides the next/* and action mocks.
import { fireEvent } from "@testing-library/react";
import { CompareView, type CompareProfile, type CompareRow } from "@/components/compare-view";
import { EquipmentForms } from "@/components/equipment-form";
import { ProButton } from "@/components/pro-button";
import { ProfileForm } from "@/components/profile-form";
import { countryOptions } from "@/lib/field-display";
import { PurchaseForm } from "@/components/purchase-form";
import { TuttirialView } from "@/components/tuttirial-view";
import { UsedForm } from "@/components/used-form";
import { tFor } from "@/i18n/core";
import type { Equipment } from "@/lib/equipment";
import { render } from "@testing-library/react";
import { renderLocalized } from "./ui-helpers";

const t = tFor("en");

/** The element, with its attributes and without its children: the shell a wrapper component owns. */
export const shell = (el: Element | null | undefined): string => {
  if (!el) throw new Error("pinned element is missing");
  return (el.cloneNode(false) as Element).outerHTML;
};
const html = (el: Element | null | undefined): string => {
  if (!el) throw new Error("pinned element is missing");
  return el.outerHTML;
};
/** useId values differ between React versions and render orders: the wiring is checked by its own cells. */
const noIds = (s: string): string => s.replace(/(\sid|\saria-labelledby|\saria-describedby)="[^"]*"/g, '$1="ID"');
/** The default date of the used-form is the machine's today. */
const noDate = (s: string): string => s.replace(/value="\d{4}-\d{2}-\d{2}"/g, 'value="DATE"');
const byId = (id: string) => document.getElementById(id);

export type Pins = Record<string, string>;

export function equipmentPins(): Pins {
  // a SAVED printer, so the value attributes differ from the labels; a dryer left empty
  const equipment: Equipment = {
    printer: {
      name: "DEMO Printer",
      maxNozzleC: 260,
      maxBedC: 100,
      enclosed: true,
      heatedChamber: false,
      maxChamberC: null,
      heatedToolheads: 1,
      hardenedNozzle: null,
      buildVolume: "220x220x250",
    },
    dryer: null,
  };
  renderLocalized(<EquipmentForms equipment={equipment} />, "en");
  const out: Pins = {};
  // name and buildVolume carry sm:col-span-2, the number fields a unit, the tristates a select, the int none
  for (const k of ["name", "maxNozzleC", "enclosed", "hardenedNozzle", "heatedToolheads", "buildVolume"])
    out[`eq.printer.${k}`] = html(byId(`eq-printer-${k}`)?.parentElement);
  for (const k of ["name", "minC", "zones", "powerW"]) out[`eq.dryer.${k}`] = html(byId(`eq-dryer-${k}`)?.parentElement);
  return out;
}

export function purchasePins(): Pins {
  const profiles = [
    { id: 1, label: "DEMO Polymers DEMO PLA", search: "demo polymers demo pla", netWeightG: 1000 },
    { id: 2, label: "DEMO Flex DEMO TPU", search: "demo flex demo tpu", netWeightG: 750 },
  ];
  const { container } = renderLocalized(<PurchaseForm systemCurrency="HUF" profiles={profiles} today="2026-01-02" />, "en");
  const sections = container.querySelectorAll("section");
  return {
    "purchase.transaction": html(sections[0]),
    "purchase.itemRow": html(sections[1].querySelector(".space-y-3")?.firstElementChild),
  };
}

export function profilePins(): Pins {
  const initial = {
    manufacturer: "DEMO Maker",
    brand: "",
    materialFamily: "PLA",
    diameterMm: "1.75",
    colorHex: "#aabbcc",
    description: "A note",
  };
  const origins = { manufacturer: "estimate", diameterMm: "datasheet" };
  const specs = [{ key: "tensile", label: "Tensile strength", value: "40", unit: "MPa", testMethod: "ISO 527", origin: "datasheet" }];
  const { container } = renderLocalized(
    <ProfileForm id={7} initial={initial} origins={origins} specs={specs} countries={countryOptions("en")} />,
    "en",
  );
  const out: Pins = {};
  const details = [...container.querySelectorAll("details")];
  details.forEach((d, i) => {
    const summary = d.querySelector(":scope > summary");
    out[`profile.details.${i}`] = [shell(d), html(summary), shell(summary?.nextElementSibling)].join("\n");
  });
  // one field per (type, unit, required, hint) combination that exists in FIELDS
  for (const k of [
    "manufacturer",
    "brand",
    "materialFamily",
    "materialNameRaw",
    "colorHex",
    "diameterMm",
    "description",
    "abrasive",
    "flowRatio",
    "compatibility",
    "datasheetUrl",
  ]) {
    out[`profile.field.${k}`] = html(byId(`f.${k}`)?.closest("details > div > div"));
  }
  out["profile.specRow"] = html(details[details.length - 1].querySelector(".grid.gap-2"));
  return out;
}

const PROFILE = (id: number, label: string, sub: string, hex: string | null, family: string): CompareProfile => ({
  id,
  label,
  sub,
  hex,
  family,
  search: `${label} ${sub} ${family}`.toLowerCase(),
});
const cell = (text: string) => ({ text, estimate: false, origin: null });

export function comparePins(): Pins {
  const all = [PROFILE(1, "DEMO PLA", "black", "#111111", "PLA"), PROFILE(2, "DEMO PETG", "grey", null, "PETG")];
  const rows: CompareRow[] = [
    { key: "nozzle", label: "Nozzle", unit: "C", group: "Temperature", values: { 1: cell("210"), 2: cell("240") } },
  ];
  const out: Pins = {};
  const empty = renderLocalized(<CompareView all={all} selected={[]} rows={rows} />, "en");
  out["compare.empty"] = html(empty.container.querySelector(".border-dashed"));
  empty.unmount();
  const { container } = renderLocalized(<CompareView all={all} selected={[1, 2]} rows={rows} />, "en");
  const table = container.querySelector("table");
  out["compare.table"] = [shell(table?.parentElement?.parentElement), shell(table?.parentElement), shell(table)].join("\n");
  return out;
}

export function tuttirialPins(): Pins {
  // the view remembers cards/table in localStorage: every render starts from the default
  localStorage.clear();
  const equipment: Equipment = { printer: null, dryer: null };
  const out: Pins = {};
  const empty = renderLocalized(<TuttirialView initialQ="zzzzqq-no-such-filament" stock={{}} equipment={equipment} />, "en");
  out["tut.empty"] = html(empty.container.querySelector(".border-dashed"));
  empty.unmount();
  const { container } = renderLocalized(<TuttirialView initialQ="" stock={{}} equipment={equipment} />, "en");
  const rules = container.querySelector("details");
  const summary = rules?.querySelector(":scope > summary");
  out["tut.rules"] = [shell(rules), html(summary), shell(summary?.nextElementSibling)].join("\n");
  out["tut.filters"] = html(container.querySelector(".mt-3.grid"));
  out["tut.sort"] = html(container.querySelector("select"));
  fireEvent.click(container.querySelector(`button[aria-pressed="false"]`) as Element);
  const table = container.querySelector("table");
  out["tut.table"] = [shell(table?.parentElement), shell(table)].join("\n");
  return out;
}

export async function usedPins(): Promise<Pins> {
  const el = await UsedForm({ spoolId: 3, profileId: 5, code: "S-1", returnTo: "/catalog" });
  const { container } = render(el);
  const details = container.querySelector("details");
  return { "used.form": noDate(html(details)) };
}

export function proPins(): Pins {
  const { container } = renderLocalized(<ProButton formUrl="https://example.invalid/form" />, "en");
  const out: Pins = { "pro.trigger": html(container.querySelector("button")) };
  fireEvent.click(container.querySelector("button") as Element);
  const dialog = document.querySelector('[role="dialog"]');
  out["pro.backdrop"] = shell(dialog?.parentElement);
  out["pro.panel"] = noIds(shell(dialog));
  out["pro.header"] = noIds(html(dialog?.firstElementChild));
  out["pro.footer"] = html(dialog?.lastElementChild);
  return out;
}

export { t };
