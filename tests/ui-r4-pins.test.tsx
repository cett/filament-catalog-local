// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProButton } from "@/components/pro-button";
import { tFor } from "@/i18n/core";
import { comparePins, equipmentPins, profilePins, proPins, purchasePins, tuttirialPins, usedPins, type Pins } from "./r4-pin-fixtures";
import { renderLocalized } from "./ui-helpers";

// The markup of every call site the UI templates (Field, Select, Disclosure, DataTable, Dialog) will replace, pinned as
// literal strings taken from the components BEFORE the templates exist (the fixtures render them, see r4-pin-fixtures.tsx),
// and the behavior of the PRO dialog that tests/ui-pro.test.tsx does not pin yet. A converted call site has to leave
// every literal below green, byte for byte: attribute order, class strings, the empty `class=""` of the equipment wrapper.
// Wrapper elements are pinned as shells (the element without its children) so the wrapper a template owns is visible.

vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/compare",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/app/actions", () => ({
  saveProfileAction: vi.fn(),
  createPurchaseAction: vi.fn(),
  addSpoolEventAction: vi.fn(),
}));
vi.mock("@/app/equipment-actions", () => ({
  savePrinterAction: vi.fn(),
  saveDryerAction: vi.fn(),
  clearPrinterAction: vi.fn(),
  clearDryerAction: vi.fn(),
}));
vi.mock("@/i18n/server", async () => {
  const { tFor: tForLocale } = await import("@/i18n/core");
  return { getT: async () => ({ t: tForLocale("en"), locale: "en" }) };
});

afterEach(() => {
  cleanup();
  document.body.style.overflow = "";
  localStorage.clear();
});

const PINS: Record<string, string> = {
  "eq.printer.name":
    '<div class="sm:col-span-2"><label for="eq-printer-name" class="label">Printer model (name)</label><input id="eq-printer-name" class="input" autocomplete="off" aria-describedby="eq-printer-name-help" inputmode="text" value="DEMO Printer" name="name"><p id="eq-printer-name-help" class="mt-1 text-xs leading-relaxed text-faint">The machine\'s model name, e.g. on the box or the manufacturer\'s page. For your reference only; it isn\'t used in the calculation.</p></div>',
  "eq.printer.maxNozzleC":
    '<div class=""><label for="eq-printer-maxNozzleC" class="label">Max. nozzle temperature<span class="text-faint"> (°C)</span></label><input id="eq-printer-maxNozzleC" class="input" autocomplete="off" aria-describedby="eq-printer-maxNozzleC-help" inputmode="decimal" value="260" name="maxNozzleC"><p id="eq-printer-maxNozzleC-help" class="mt-1 text-xs leading-relaxed text-faint">The highest temperature the nozzle (hotend) is allowed to reach. On the manufacturer\'s spec sheet it\'s called “Max. nozzle temperature”; most machines manage 260–300 °C.</p></div>',
  "eq.printer.enclosed":
    '<div class=""><label for="eq-printer-enclosed" class="label">Enclosed build space (door, housing)</label><select id="eq-printer-enclosed" name="enclosed" class="input" aria-describedby="eq-printer-enclosed-help"><option value="">not sure</option><option value="yes" selected="">yes</option><option value="no">no</option></select><p id="eq-printer-enclosed-help" class="mt-1 text-xs leading-relaxed text-faint">Does the machine have a door or housing that encloses the print area? If it\'s closed on the sides and the top, answer yes; for an open or frame-only machine, no.</p></div>',
  "eq.printer.hardenedNozzle":
    '<div class=""><label for="eq-printer-hardenedNozzle" class="label">Hardened (wear-resistant) nozzle</label><select id="eq-printer-hardenedNozzle" name="hardenedNozzle" class="input" aria-describedby="eq-printer-hardenedNozzle-help"><option value="" selected="">not sure</option><option value="yes">yes</option><option value="no">no</option></select><p id="eq-printer-hardenedNozzle-help" class="mt-1 text-xs leading-relaxed text-faint">Is there a hardened steel or other wear-resistant nozzle in the machine (not brass)? Needed for carbon- and glass-fiber materials. If you\'re not sure, leave it on “don\'t know”.</p></div>',
  "eq.printer.heatedToolheads":
    '<div class=""><label for="eq-printer-heatedToolheads" class="label">Number of heated toolheads</label><input id="eq-printer-heatedToolheads" class="input" autocomplete="off" aria-describedby="eq-printer-heatedToolheads-help" inputmode="numeric" value="1" name="heatedToolheads"><p id="eq-printer-heatedToolheads-help" class="mt-1 text-xs leading-relaxed text-faint">How many toolheads (nozzles) can be heated independently. Most machines have 1; multi-head or tool-changer machines have more.</p></div>',
  "eq.printer.buildVolume":
    '<div class="sm:col-span-2"><label for="eq-printer-buildVolume" class="label">Build volume</label><input id="eq-printer-buildVolume" class="input" autocomplete="off" aria-describedby="eq-printer-buildVolume-help" inputmode="text" value="220x220x250" name="buildVolume"><p id="eq-printer-buildVolume-help" class="mt-1 text-xs leading-relaxed text-faint">The size of the build volume, e.g. “256 × 256 × 256 mm”. Informational only.</p></div>',
  "eq.dryer.name":
    '<div class="sm:col-span-2"><label for="eq-dryer-name" class="label">Dryer model (name)</label><input id="eq-dryer-name" class="input" autocomplete="off" aria-describedby="eq-dryer-name-help" inputmode="text" value="" name="name"><p id="eq-dryer-name-help" class="mt-1 text-xs leading-relaxed text-faint">The dryer\'s model name (on the box or the manufacturer\'s page). Informational only.</p></div>',
  "eq.dryer.minC":
    '<div class=""><label for="eq-dryer-minC" class="label">Minimum temperature<span class="text-faint"> (°C)</span></label><input id="eq-dryer-minC" class="input" autocomplete="off" aria-describedby="eq-dryer-minC-help" inputmode="decimal" value="" name="minC"><p id="eq-dryer-minC-help" class="mt-1 text-xs leading-relaxed text-faint">The lowest temperature you can set. On the spec sheet it\'s the first value of “Temperature range”.</p></div>',
  "eq.dryer.zones":
    '<div class=""><label for="eq-dryer-zones" class="label">Number of zones</label><input id="eq-dryer-zones" class="input" autocomplete="off" aria-describedby="eq-dryer-zones-help" inputmode="numeric" value="" name="zones"><p id="eq-dryer-zones-help" class="mt-1 text-xs leading-relaxed text-faint">How many spools can be dried independently, each with its own temperature and timer. A simple dryer has 1.</p></div>',
  "eq.dryer.powerW":
    '<div class=""><label for="eq-dryer-powerW" class="label">Power<span class="text-faint"> (W)</span></label><input id="eq-dryer-powerW" class="input" autocomplete="off" aria-describedby="eq-dryer-powerW-help" inputmode="decimal" value="" name="powerW"><p id="eq-dryer-powerW-help" class="mt-1 text-xs leading-relaxed text-faint">The dryer\'s power in watts (on the rating plate or spec sheet). Informational only.</p></div>',
  "purchase.transaction":
    '<section class="card"><h2 class="mb-4 text-base font-semibold">Transaction</h2><div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"><label><span class="label">Purchase date</span><input class="input" type="date" value="2026-01-02" name="purchasedAt"></label><label><span class="label">Seller / shop</span><input class="input" value="" name="seller"></label><label class="sm:col-span-2 lg:col-span-2"><span class="label">Shop URL</span><input inputmode="url" placeholder="https://…" spellcheck="false" class="input" type="text" value="" name="sellerUrl"></label><label><span class="label">Order ID</span><input class="input mono" value="" name="orderReference"></label><label><span class="label">Currency</span><input readonly="" class="input mono" aria-describedby="purchase-currency-hint" value="HUF"><span id="purchase-currency-hint" class="mt-1 block text-xs text-muted">The system currency. It can be changed in Settings while there are no purchases.</span></label><label><span class="label">Total shipping</span><input inputmode="decimal" class="input" placeholder="if known" value="" name="shippingTotal"></label><label><span class="label">Coupon / discount total</span><input inputmode="decimal" class="input" placeholder="if known" value="" name="discountTotal"></label><label><span class="label">Order total price</span><input inputmode="decimal" class="input" placeholder="if known" value="" name="orderTotal"></label><label><span class="label">Physical receipt date</span><input class="input" type="date" value="" name="receivedAt"></label><label class="sm:col-span-2"><span class="label">Location (for the new spools)</span><input class="input" placeholder="e.g. Shelf A / box 2" value="" name="location"></label><label class="sm:col-span-2"><span class="label">Note</span><input class="input" value="" name="notes"></label></div></section>',
  "purchase.itemRow":
    '<div class="grid gap-2 rounded-xl border border-line bg-bg/40 p-3 sm:grid-cols-12"><label class="sm:col-span-5"><span class="label">Filament (material profile)</span><select class="input" required=""><option value="">— choose —</option><option value="1">DEMO Polymers DEMO PLA</option><option value="2">DEMO Flex DEMO TPU</option></select></label><label class="sm:col-span-2"><span class="label">Variant</span><input class="input" placeholder="optional" value=""></label><label class="sm:col-span-1"><span class="label">Qty</span><input class="input" min="1" max="200" required="" type="number" value="1"></label><label class="sm:col-span-2"><span class="label">Unit price</span><input class="input" inputmode="decimal" placeholder="if known" value=""></label><label class="sm:col-span-1"><span class="label" title="Shipping per spool, if the invoice states it">Ship./pc.</span><input class="input" inputmode="decimal" value=""></label><div class="flex items-end sm:col-span-1"><button type="button" class="btn btn-ghost btn-sm w-full" disabled="" aria-label="Delete item 1">✕</button></div></div>',
  "profile.details.0":
    '<details class="card !p-0" open=""></details>\n<summary class="flex items-center justify-between gap-3 px-5 py-4"><span class="flex items-center gap-2 text-base font-semibold tracking-tight"><span class="chev text-faint">▸</span>Identification</span><span class="text-xs text-faint">2 / 12 filled</span></summary>\n<div class="grid gap-x-4 gap-y-4 border-t border-line px-5 py-5 sm:grid-cols-2 xl:grid-cols-3"></div>',
  "profile.details.1":
    '<details class="card !p-0" open=""></details>\n<summary class="flex items-center justify-between gap-3 px-5 py-4"><span class="flex items-center gap-2 text-base font-semibold tracking-tight"><span class="chev text-faint">▸</span>Colour and appearance</span><span class="text-xs text-faint">1 / 14 filled</span></summary>\n<div class="grid gap-x-4 gap-y-4 border-t border-line px-5 py-5 sm:grid-cols-2 xl:grid-cols-3"></div>',
  "profile.details.2":
    '<details class="card !p-0" open=""></details>\n<summary class="flex items-center justify-between gap-3 px-5 py-4"><span class="flex items-center gap-2 text-base font-semibold tracking-tight"><span class="chev text-faint">▸</span>Physical data and spool</span><span class="text-xs text-faint">1 / 8 filled</span></summary>\n<div class="grid gap-x-4 gap-y-4 border-t border-line px-5 py-5 sm:grid-cols-2 xl:grid-cols-3"></div>',
  "profile.details.3":
    '<details class="card !p-0" open=""></details>\n<summary class="flex items-center justify-between gap-3 px-5 py-4"><span class="flex items-center gap-2 text-base font-semibold tracking-tight"><span class="chev text-faint">▸</span>Description and use</span><span class="text-xs text-faint">1 / 5 filled</span></summary>\n<div class="grid gap-x-4 gap-y-4 border-t border-line px-5 py-5 sm:grid-cols-2 xl:grid-cols-3"></div>',
  "profile.details.4":
    '<details class="card !p-0"></details>\n<summary class="flex items-center justify-between gap-3 px-5 py-4"><span class="flex items-center gap-2 text-base font-semibold tracking-tight"><span class="chev text-faint">▸</span>Properties</span><span class="text-xs text-faint">0 / 9 filled</span></summary>\n<div class="grid gap-x-4 gap-y-4 border-t border-line px-5 py-5 sm:grid-cols-2 xl:grid-cols-3"></div>',
  "profile.details.5":
    '<details class="card !p-0"></details>\n<summary class="flex items-center justify-between gap-3 px-5 py-4"><span class="flex items-center gap-2 text-base font-semibold tracking-tight"><span class="chev text-faint">▸</span>Hardware requirements</span><span class="text-xs text-faint">0 / 6 filled</span></summary>\n<div class="grid gap-x-4 gap-y-4 border-t border-line px-5 py-5 sm:grid-cols-2 xl:grid-cols-3"></div>',
  "profile.details.6":
    '<details class="card !p-0" open=""></details>\n<summary class="flex items-center justify-between gap-3 px-5 py-4"><span class="flex items-center gap-2 text-base font-semibold tracking-tight"><span class="chev text-faint">▸</span>Manufacturer print recommendation</span><span class="text-xs text-faint">0 / 18 filled</span></summary>\n<div class="grid gap-x-4 gap-y-4 border-t border-line px-5 py-5 sm:grid-cols-2 xl:grid-cols-3"></div>',
  "profile.details.7":
    '<details class="card !p-0" open=""></details>\n<summary class="flex items-center justify-between gap-3 px-5 py-4"><span class="flex items-center gap-2 text-base font-semibold tracking-tight"><span class="chev text-faint">▸</span>Drying and storage</span><span class="text-xs text-faint">0 / 3 filled</span></summary>\n<div class="grid gap-x-4 gap-y-4 border-t border-line px-5 py-5 sm:grid-cols-2 xl:grid-cols-3"></div>',
  "profile.details.8":
    '<details class="card !p-0"></details>\n<summary class="flex items-center justify-between gap-3 px-5 py-4"><span class="flex items-center gap-2 text-base font-semibold tracking-tight"><span class="chev text-faint">▸</span>Compatibility and documents</span><span class="text-xs text-faint">0 / 4 filled</span></summary>\n<div class="grid gap-x-4 gap-y-4 border-t border-line px-5 py-5 sm:grid-cols-2 xl:grid-cols-3"></div>',
  "profile.details.9":
    '<details class="card !p-0" open=""></details>\n<summary class="flex items-center justify-between gap-3 px-5 py-4"><span class="flex items-center gap-2 text-base font-semibold tracking-tight"><span class="chev text-faint">▸</span>Technical data (with unit and test method)</span><span class="text-xs text-faint">1 row</span></summary>\n<div class="space-y-3 border-t border-line px-5 py-5"></div>',
  "profile.field.manufacturer":
    '<div class=""><div class="label"><label for="f.manufacturer">Manufacturer<span class="ml-0.5 text-accent" aria-hidden="true">*</span></label><select name="o.manufacturer" aria-label="Manufacturer – data origin" class="max-w-[8.5rem] cursor-pointer rounded border bg-transparent px-1 py-0.5 text-[10.5px] border-dashed border-warn/60 text-warn hover:text-fg"><option value="">origin: —</option><option value="manufacturer">Manufacturer data</option><option value="seller">Shop / seller</option><option value="email">From e-mail</option><option value="secondary">Secondary web source</option><option value="own">Own measurement / experience</option><option value="estimate" selected="">Estimate</option></select></div><input id="f.manufacturer" required="" class="input" type="text" value="DEMO Maker" name="f.manufacturer"></div>',
  "profile.field.brand":
    '<div class=""><div class="label"><label for="f.brand">Brand</label><select name="o.brand" aria-label="Brand – data origin" class="max-w-[8.5rem] cursor-pointer rounded border bg-transparent px-1 py-0.5 text-[10.5px] border-line text-faint hover:text-fg"><option value="" selected="">origin: —</option><option value="manufacturer">Manufacturer data</option><option value="seller">Shop / seller</option><option value="email">From e-mail</option><option value="secondary">Secondary web source</option><option value="own">Own measurement / experience</option><option value="estimate">Estimate</option></select></div><input id="f.brand" class="input" type="text" value="" name="f.brand"></div>',
  "profile.field.materialFamily":
    '<div class=""><div class="label"><label for="f.materialFamily">Material family<span class="ml-0.5 text-accent" aria-hidden="true">*</span></label><select name="o.materialFamily" aria-label="Material family – data origin" class="max-w-[8.5rem] cursor-pointer rounded border bg-transparent px-1 py-0.5 text-[10.5px] border-line text-faint hover:text-fg"><option value="" selected="">origin: —</option><option value="manufacturer">Manufacturer data</option><option value="seller">Shop / seller</option><option value="email">From e-mail</option><option value="secondary">Secondary web source</option><option value="own">Own measurement / experience</option><option value="estimate">Estimate</option></select></div><select id="f.materialFamily" name="f.materialFamily" required="" class="input"><option value="">— choose —</option><option value="PLA" selected="">PLA</option><option value="PLA+">PLA+</option><option value="PETG">PETG</option><option value="PCTG">PCTG</option><option value="ABS">ABS</option><option value="ASA">ASA</option><option value="TPU">TPU</option><option value="TPE">TPE</option><option value="PA/Nylon">PA/Nylon</option><option value="PC">PC</option><option value="PP">PP</option><option value="PVA">PVA</option><option value="HIPS">HIPS</option><option value="PVB">PVB</option><option value="PET">PET</option><option value="PPS">PPS</option><option value="Kompozit">Composite</option><option value="Egyéb">Other</option></select></div>',
  "profile.field.materialNameRaw":
    '<div class=""><div class="label"><label for="f.materialNameRaw">Manufacturer material name</label><select name="o.materialNameRaw" aria-label="Manufacturer material name – data origin" class="max-w-[8.5rem] cursor-pointer rounded border bg-transparent px-1 py-0.5 text-[10.5px] border-line text-faint hover:text-fg"><option value="" selected="">origin: —</option><option value="manufacturer">Manufacturer data</option><option value="seller">Shop / seller</option><option value="email">From e-mail</option><option value="secondary">Secondary web source</option><option value="own">Own measurement / experience</option><option value="estimate">Estimate</option></select></div><input id="f.materialNameRaw" aria-describedby="f.materialNameRaw-hint" class="input" type="text" value="" name="f.materialNameRaw"><p id="f.materialNameRaw-hint" class="mt-1 text-[11px] text-faint">Unchanged, exactly as the manufacturer writes it</p></div>',
  "profile.field.colorHex":
    '<div class=""><div class="label"><label for="f.colorHex">Colour swatch (hex)</label><select name="o.colorHex" aria-label="Colour swatch (hex) – data origin" class="max-w-[8.5rem] cursor-pointer rounded border bg-transparent px-1 py-0.5 text-[10.5px] border-line text-faint hover:text-fg"><option value="" selected="">origin: —</option><option value="manufacturer">Manufacturer data</option><option value="seller">Shop / seller</option><option value="email">From e-mail</option><option value="secondary">Secondary web source</option><option value="own">Own measurement / experience</option><option value="estimate">Estimate</option></select></div><div class="flex gap-2"><input aria-label="Color picker" class="h-[38px] w-12 cursor-pointer rounded-lg border border-line-strong bg-bg p-1" type="color" value="#aabbcc"><input id="f.colorHex" placeholder="#RRGGBB" pattern="#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})" class="input mono" value="#aabbcc" name="f.colorHex"></div><p id="f.colorHex-hint" class="mt-1 text-[11px] text-faint">#RRGGBB – for display only</p></div>',
  "profile.field.diameterMm":
    '<div class=""><div class="label"><label for="f.diameterMm">Diameter<span class="ml-1 font-normal text-faint">(mm)</span></label><select name="o.diameterMm" aria-label="Diameter – data origin" class="max-w-[8.5rem] cursor-pointer rounded border bg-transparent px-1 py-0.5 text-[10.5px] border-line text-faint hover:text-fg"><option value="">origin: —</option><option value="manufacturer">Manufacturer data</option><option value="seller">Shop / seller</option><option value="email">From e-mail</option><option value="secondary">Secondary web source</option><option value="own">Own measurement / experience</option><option value="estimate">Estimate</option></select></div><input id="f.diameterMm" class="input" inputmode="decimal" type="text" value="1.75" name="f.diameterMm"></div>',
  "profile.field.description":
    '<div class="sm:col-span-2 xl:col-span-3"><div class="label"><label for="f.description">Manufacturer description</label><select name="o.description" aria-label="Manufacturer description – data origin" class="max-w-[8.5rem] cursor-pointer rounded border bg-transparent px-1 py-0.5 text-[10.5px] border-line text-faint hover:text-fg"><option value="" selected="">origin: —</option><option value="manufacturer">Manufacturer data</option><option value="seller">Shop / seller</option><option value="email">From e-mail</option><option value="secondary">Secondary web source</option><option value="own">Own measurement / experience</option><option value="estimate">Estimate</option></select></div><textarea id="f.description" name="f.description" class="input" rows="3">A note</textarea></div>',
  "profile.field.abrasive":
    '<div class=""><div class="label"><label for="f.abrasive">Abrasive</label><select name="o.abrasive" aria-label="Abrasive – data origin" class="max-w-[8.5rem] cursor-pointer rounded border bg-transparent px-1 py-0.5 text-[10.5px] border-line text-faint hover:text-fg"><option value="" selected="">origin: —</option><option value="manufacturer">Manufacturer data</option><option value="seller">Shop / seller</option><option value="email">From e-mail</option><option value="secondary">Secondary web source</option><option value="own">Own measurement / experience</option><option value="estimate">Estimate</option></select></div><select id="f.abrasive" name="f.abrasive" class="input"><option value="" selected="">unknown</option><option value="yes">yes</option><option value="no">no</option></select></div>',
  "profile.field.flowRatio":
    '<div class=""><div class="label"><label for="f.flowRatio">Flow ratio</label><select name="o.flowRatio" aria-label="Flow ratio – data origin" class="max-w-[8.5rem] cursor-pointer rounded border bg-transparent px-1 py-0.5 text-[10.5px] border-line text-faint hover:text-fg"><option value="" selected="">origin: —</option><option value="manufacturer">Manufacturer data</option><option value="seller">Shop / seller</option><option value="email">From e-mail</option><option value="secondary">Secondary web source</option><option value="own">Own measurement / experience</option><option value="estimate">Estimate</option></select></div><input id="f.flowRatio" class="input" inputmode="decimal" type="text" value="" name="f.flowRatio"></div>',
  "profile.field.compatibility":
    '<div class="sm:col-span-2 xl:col-span-3"><div class="label"><label for="f.compatibility">Compatibility</label><select name="o.compatibility" aria-label="Compatibility – data origin" class="max-w-[8.5rem] cursor-pointer rounded border bg-transparent px-1 py-0.5 text-[10.5px] border-line text-faint hover:text-fg"><option value="" selected="">origin: —</option><option value="manufacturer">Manufacturer data</option><option value="seller">Shop / seller</option><option value="email">From e-mail</option><option value="secondary">Secondary web source</option><option value="own">Own measurement / experience</option><option value="estimate">Estimate</option></select></div><textarea id="f.compatibility" name="f.compatibility" aria-describedby="f.compatibility-hint" class="input" rows="3"></textarea><p id="f.compatibility-hint" class="mt-1 text-[11px] text-faint">e.g. AMS/IFS, multi-material pairing, supports</p></div>',
  "profile.field.datasheetUrl":
    '<div class=""><div class="label"><label for="f.datasheetUrl">Manufacturer product page URL</label><select name="o.datasheetUrl" aria-label="Manufacturer product page URL – data origin" class="max-w-[8.5rem] cursor-pointer rounded border bg-transparent px-1 py-0.5 text-[10.5px] border-line text-faint hover:text-fg"><option value="" selected="">origin: —</option><option value="manufacturer">Manufacturer data</option><option value="seller">Shop / seller</option><option value="email">From e-mail</option><option value="secondary">Secondary web source</option><option value="own">Own measurement / experience</option><option value="estimate">Estimate</option></select></div><input id="f.datasheetUrl" class="input" placeholder="https://…" type="url" value="" name="f.datasheetUrl"></div>',
  "profile.specRow":
    '<div class="grid gap-2 rounded-xl border border-line bg-bg/40 p-3 sm:grid-cols-12"><label class="sm:col-span-3"><span class="label">Name</span><input class="input" list="spec-presets" aria-label="Technical data name" value="Tensile strength"></label><label class="sm:col-span-2"><span class="label">Value</span><input class="input" value="40"></label><label class="sm:col-span-2"><span class="label">Unit</span><input class="input" placeholder="MPa, °C…" value="MPa"></label><label class="sm:col-span-2"><span class="label">Test method</span><input class="input" placeholder="ISO 527…" value="ISO 527"></label><label class="sm:col-span-2"><span class="label">Origin</span><select class="input"><option value="">not specified</option><option value="manufacturer">Manufacturer data</option><option value="seller">Shop / seller</option><option value="email">From e-mail</option><option value="secondary">Secondary web source</option><option value="own">Own measurement / experience</option><option value="estimate">Estimate</option></select></label><div class="flex items-end sm:col-span-1"><button type="button" class="btn btn-ghost btn-sm w-full" aria-label="Delete Tensile strength">✕</button></div></div>',
  "compare.empty":
    '<div class="rounded-xl border border-dashed border-line-strong px-6 py-10 text-center text-sm text-muted">Choose at least one material from the list above (two or more to compare).</div>',
  "compare.table": '<section class="card !p-0"></section>\n<div class="overflow-x-auto"></div>\n<table class="tbl"></table>',
  "tut.empty":
    '<div class="rounded-xl border border-dashed border-line-strong px-6 py-10 text-center"><p class="font-medium">No filament matches the filter</p><p class="mt-1 text-sm text-muted">Try a shorter search term, or clear the filters.</p></div>',
  "tut.rules":
    '<details class="card !p-0"></details>\n<summary class="flex items-center gap-2 px-5 py-3.5 text-sm font-semibold"><span class="chev text-faint">▸</span> Four basic rules</summary>\n<div class="grid gap-3 border-t border-line p-5 sm:grid-cols-2"></div>',
  "tut.filters":
    '<div class="mt-3 grid gap-3 border-t border-line pt-3 sm:grid-cols-2 lg:grid-cols-5"><label><span class="label">Fits my machine</span><select class="input" disabled=""><option value="">All</option><option value="printable">Everything printable</option><option value="ideal">Ideal for your printer</option><option value="ok">Prints well</option><option value="limit">Borderline</option><option value="no">Not printable</option></select></label><label><span class="label">Nozzle</span><select class="input"><option value="">Any</option><option value="no">Plain (brass) is enough</option><option value="yes">Hardened nozzle needed</option></select></label><label><span class="label">Chamber</span><select class="input"><option value="">Any</option><option value="none">Works without heating</option><option value="heated">Requires a heated chamber</option></select></label><label><span class="label">Nozzle temp up to <output class="tabular-nums text-fg">any</output></span><input min="200" max="420" step="10" class="w-full accent-[var(--color-accent)]" type="range" value="420"></label><label><span class="label">Drying up to <output class="tabular-nums text-fg">85 °C</output></span><input min="45" max="85" step="5" class="w-full accent-[var(--color-accent)]" type="range" value="85"></label></div>',
  "tut.sort":
    '<select class="input !w-auto" aria-label="Sort"><option value="group">By group</option><option value="name">Name (A–Z)</option><option value="fit">Fits my machine</option><option value="ease">Easiest first</option><option value="strength">Strongest first</option><option value="heat">Most heat-resistant first</option><option value="flex">Most flexible first</option><option value="nozzle">Nozzle temp ↑</option><option value="dry">Drying temp ↑</option></select>',
  "tut.table": '<div class="card overflow-x-auto !p-0"></div>\n<table class="tbl min-w-[1100px]"></table>',
  "used.form":
    '<details class="group relative"><summary class="btn btn-sm inline-flex cursor-pointer list-none" aria-label="Log filament used – S-1">I used some</summary><form action="javascript:throw new Error(\'A React form was unexpectedly submitted. If you called form.submit() manually, consider using form.requestSubmit() instead. If you\\\'re trying to use event.stopPropagation() in a submit event handler, consider also calling event.preventDefault().\')" class="mt-2 grid w-64 max-w-full gap-2 rounded-xl border border-line-strong bg-surface p-3 text-left"><input type="hidden" value="5" name="profileId"><input type="hidden" value="3" name="spoolId"><input type="hidden" value="print_use" name="type"><input type="hidden" value="/catalog" name="returnTo"><p class="text-sm font-semibold">How much did you use?</p><label><span class="label">Used (g)</span><input inputmode="decimal" class="input" placeholder="e.g. 42" required="" autocomplete="off" name="usedG"><span class="mt-1 block text-[11px] leading-snug text-faint">The grams actually used up, not the slicer\'s planned figure. A print that stopped early used less.</span></label><label><span class="label">Date</span><input class="input" type="date" value="DATE" name="at"></label><label><span class="label">Name (the item)</span><input required="" maxlength="200" class="input" placeholder="e.g. bracket" name="note"></label><label><span class="label">Note (optional)</span><input class="input" placeholder="e.g. 3 pcs, 0.2 mm" maxlength="500" name="printNote"></label><label><span class="label">Project</span><input list="print-projects" class="input" maxlength="200" autocomplete="off" name="printProject"></label><label class="flex cursor-pointer items-start gap-2 text-sm"><input class="mt-0.5" type="checkbox" value="on" name="printFailed"><span>Failed print<span class="block text-[11px] leading-snug text-faint">The filament is used up either way.</span></span></label><label><span class="label">Of which waste (g)</span><input inputmode="decimal" class="input" autocomplete="off" name="printWasteG"><span class="mt-1 block text-[11px] leading-snug text-faint">Successful prints only: a part of the grams used (purge, supports, a spoiled piece), not on top of them.</span></label><label><span class="label">Failure reason</span><select name="printFailReason" class="input"><option value="">Not given</option><option value="adhesion">Adhesion, came loose</option><option value="spaghetti">Spaghetti</option><option value="layer_shift">Layer shift</option><option value="clog">Clog or under-extrusion</option><option value="filament">Filament tangled, broke or ran out</option><option value="quality">Quality: stringing, warping, surface</option><option value="design">Model or slicing error</option><option value="stopped">Stopped by hand</option><option value="printer">Printer fault or power cut</option><option value="other">Other</option></select><span class="mt-1 block text-[11px] leading-snug text-faint">Failed prints only: all of their grams are waste.</span></label><p class="text-[11px] leading-snug text-faint">The remainder is updated as an estimate (≈); a sealed spool switches to “open”.</p><button class="btn btn-primary btn-sm">Log it</button></form></details>',
  "pro.trigger":
    '<button type="button" aria-haspopup="dialog" aria-label="About the upcoming PRO version" class="rounded-lg border border-accent/50 bg-accent/10 px-3 py-1.5 text-xs font-bold tracking-wider text-accent-soft transition hover:bg-accent/20">PRO</button>',
  "pro.backdrop":
    '<div class="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/60 p-4 backdrop-blur-sm no-print"></div>',
  "pro.panel":
    '<div role="dialog" aria-modal="true" aria-labelledby="ID" aria-describedby="ID" class="card w-full max-w-lg animate-fade !p-6 shadow-2xl"></div>',
  "pro.header":
    '<div class="flex items-start justify-between gap-3"><h2 id="ID" class="text-xl font-semibold tracking-tight">PRO is coming soon</h2><button type="button" class="btn btn-ghost btn-sm -mr-2 -mt-1" aria-label="Close">✕</button></div>',
  "pro.footer":
    '<div class="mt-5 flex flex-wrap items-center justify-end gap-2"><button type="button" class="btn btn-ghost">Close</button><a href="https://example.invalid/form" target="_blank" rel="noopener noreferrer" class="btn btn-primary" title="Opens in a new tab">Notify me ↗</a></div>',
};

const GROUPS: Array<[string, () => Pins | Promise<Pins>]> = [
  ["equipment-form", equipmentPins],
  ["purchase-form", purchasePins],
  ["profile-form", profilePins],
  ["compare-view", comparePins],
  ["tuttirial-view", tuttirialPins],
  ["used-form", usedPins],
  ["pro-button", proPins],
];

describe("the markup of the call sites the templates replace", () => {
  for (const [name, make] of GROUPS) {
    it(`${name}: every pinned element is byte-identical to the literal`, async () => {
      const actual = await make();
      expect(Object.keys(actual).length).toBeGreaterThan(0);
      for (const [key, html] of Object.entries(actual)) {
        expect(PINS[key], `${key} has no literal`).toBeDefined();
        expect(html, key).toBe(PINS[key]);
      }
    });
  }

  it("the literals and the fixtures cover exactly the same elements (no orphan literal, no unpinned element)", async () => {
    const actual: Pins = {};
    for (const [, make] of GROUPS) {
      Object.assign(actual, await make());
      cleanup();
    }
    expect(Object.keys(actual).sort()).toStrictEqual(Object.keys(PINS).sort());
  });

  it("fixtures break coincidences: a unit on some fields only, a hint on some only, wide and normal wrappers", () => {
    // equipment: name and buildVolume span two columns, the others have the empty class; only the number fields have a unit
    expect(PINS["eq.printer.name"]).toContain('<div class="sm:col-span-2">');
    expect(PINS["eq.printer.buildVolume"]).toContain('<div class="sm:col-span-2">');
    expect(PINS["eq.printer.maxNozzleC"]).toContain('<span class="text-faint"> (°C)</span>');
    expect(PINS["eq.printer.enclosed"]).not.toContain('text-faint"> (');
    expect(PINS["eq.printer.enclosed"]).toContain('<div class="">');
    // profile: the unit span, the hint paragraph and the required star appear on different fields
    expect(PINS["profile.field.diameterMm"]).toContain('class="ml-1 font-normal text-faint"');
    expect(PINS["profile.field.manufacturer"]).toContain('class="ml-0.5 text-accent"');
    expect(PINS["profile.field.materialNameRaw"]).toContain('class="mt-1 text-[11px] text-faint"');
    expect(PINS["profile.field.brand"]).not.toContain("text-[11px]");
    expect(PINS["profile.field.description"]).toContain('<div class="sm:col-span-2 xl:col-span-3">');
  });
});

describe("the PRO dialog: behavior the older cells do not pin", () => {
  const t = tFor("en");
  const open = () => {
    renderLocalized(<ProButton formUrl="https://example.invalid/form" />, "en");
    const trigger = screen.getByRole("button", { name: t("pro.button.aria") });
    fireEvent.click(trigger);
    return { trigger, backdrop: () => document.querySelector('[role="dialog"]')?.parentElement as HTMLElement };
  };

  it("the trigger is a plain button that announces a dialog, and no dialog exists before it is opened", () => {
    renderLocalized(<ProButton formUrl="" />, "en");
    const trigger = screen.getByRole("button", { name: t("pro.button.aria") });
    expect(trigger.getAttribute("type")).toBe("button");
    expect(trigger.getAttribute("aria-haspopup")).toBe("dialog");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("scroll lock: the page is locked while open and the PREVIOUS overflow value comes back (not an empty string)", () => {
    document.body.style.overflow = "scroll";
    const { trigger } = open();
    expect(document.body.style.overflow).toBe("hidden");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(document.body.style.overflow).toBe("scroll");
    expect(document.activeElement).toBe(trigger);
  });

  it("a mousedown on the backdrop itself closes the dialog, and the focus goes back to the trigger", () => {
    const { trigger, backdrop } = open();
    fireEvent.mouseDown(backdrop());
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("a mousedown inside the panel does not close it, whichever element inside is hit", () => {
    open();
    const panel = document.querySelector('[role="dialog"]') as HTMLElement;
    fireEvent.mouseDown(panel);
    fireEvent.mouseDown(panel.querySelector("h2") as HTMLElement);
    fireEvent.mouseDown(panel.querySelector("p") as HTMLElement);
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it("only a MOUSEDOWN closes: a click, a mouseup or a mousedown of another element does not", () => {
    const { backdrop } = open();
    fireEvent.click(backdrop());
    fireEvent.mouseUp(backdrop());
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it("the dialog is labelled by its title and described by its lead, through two different ids", () => {
    open();
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
    const labelledBy = dialog.getAttribute("aria-labelledby") as string;
    const describedBy = dialog.getAttribute("aria-describedby") as string;
    expect(labelledBy).not.toBe(describedBy);
    expect(document.getElementById(labelledBy)?.tagName).toBe("H2");
    expect(document.getElementById(labelledBy)?.textContent).toBe(t("pro.title"));
    expect(document.getElementById(describedBy)?.textContent).toBe(t("pro.lead"));
    expect(dialog.getAttribute("aria-modal")).toBe("true");
  });

  it("Escape is a handled key (default prevented) and the listener is gone after the dialog closed", () => {
    open();
    expect(fireEvent.keyDown(document, { key: "Escape" })).toBe(false);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    // closed: neither Escape nor Tab is handled any more
    expect(fireEvent.keyDown(document, { key: "Escape" })).toBe(true);
    expect(fireEvent.keyDown(document, { key: "Tab" })).toBe(true);
  });

  it("reopening works and registers one listener: one Escape closes it, the trap still wraps", () => {
    const { trigger } = open();
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(trigger);
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect(document.body.style.overflow).toBe("hidden");
    const panel = document.querySelector('[role="dialog"]') as HTMLElement;
    const items = [...panel.querySelectorAll<HTMLElement>("a[href], button:not([disabled])")];
    items[items.length - 1].focus();
    expect(fireEvent.keyDown(document, { key: "Tab" })).toBe(false);
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.body.style.overflow).toBe("");
  });

  it("the backdrop and the panel keep the print-hidden, centered, scrollable overlay classes", () => {
    const { backdrop } = open();
    expect(backdrop().className).toBe(
      "fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/60 p-4 backdrop-blur-sm no-print",
    );
    expect((document.querySelector('[role="dialog"]') as HTMLElement).className).toBe("card w-full max-w-lg animate-fade !p-6 shadow-2xl");
  });
});
