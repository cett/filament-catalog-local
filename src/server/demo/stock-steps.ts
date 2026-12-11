import type { DBX } from "@/db/client";
import { addSpoolEvent, createPurchase, updateSpool } from "../stock";
import { getSystemCurrency } from "../system-currency";

/** The ids of the demo profiles that the stock steps refer to (the order of the `demos` list). */
export interface DemoProfileIds {
  plaBasic: number;
  plaSilk: number;
  petg: number;
  asa: number;
  pacf: number;
  tpu: number;
  plaMatte: number;
}

/** The demo purchases and their spool events: the steps of loadDemo that follow the profiles, moved here unchanged. */
export function loadStock(ids: DemoProfileIds, db: DBX): void {
  const { plaBasic, plaSilk, petg, asa, pacf, tpu, plaMatte } = ids;
  // the demo purchases are in the system currency (HUF by default): a purchase in another currency is refused
  const currency = getSystemCurrency(db);

  const p1 = createPurchase(
    {
      purchasedAt: "2026-09-14",
      seller: "DEMO Filament Bolt",
      orderReference: "DEMO-1001",
      currency,
      shippingTotal: 1990,
      discountTotal: 1500,
      orderTotal: 27460,
      sourceKind: "manual",
      sourceReference: null,
      notes: "DEMO vásárlás",
      receivedAt: "2026-09-17",
      location: "Polc A / 1. doboz",
      items: [
        { profileId: plaBasic, variant: null, quantity: 2, unitPrice: 6490, shippingShare: null, discountShare: null },
        { profileId: petg, variant: null, quantity: 1, unitPrice: 6990, shippingShare: null, discountShare: null },
        { profileId: plaSilk, variant: null, quantity: 1, unitPrice: 7490, shippingShare: null, discountShare: null },
      ],
    },
    { isDemo: true },
    db,
  );
  const p2 = createPurchase(
    {
      purchasedAt: "2026-10-22",
      seller: "DEMO Mérnöki Anyagok Kft.",
      orderReference: "DEMO-2040",
      currency,
      shippingTotal: 6.9,
      discountTotal: null,
      orderTotal: null,
      sourceKind: "manual",
      sourceReference: null,
      notes: "DEMO vásárlás – a rendelés végösszege nem ismert",
      receivedAt: "2026-10-27",
      location: "Szárazdoboz 2",
      items: [
        { profileId: asa, variant: null, quantity: 1, unitPrice: 24.9, shippingShare: null, discountShare: null },
        { profileId: pacf, variant: "0,5 kg", quantity: 1, unitPrice: 39.9, shippingShare: null, discountShare: null },
        { profileId: tpu, variant: null, quantity: 1, unitPrice: null, shippingShare: null, discountShare: null },
      ],
    },
    { isDemo: true },
    db,
  );
  const p3 = createPurchase(
    {
      purchasedAt: "2026-11-05",
      seller: "DEMO Filament Bolt",
      orderReference: "DEMO-1042",
      currency,
      shippingTotal: 0,
      discountTotal: null,
      orderTotal: 13980,
      sourceKind: "manual",
      sourceReference: null,
      notes: "DEMO vásárlás",
      receivedAt: "2026-11-08",
      location: "Polc A / 2. doboz",
      items: [{ profileId: plaMatte, variant: null, quantity: 2, unitPrice: 6990, shippingShare: null, discountShare: null }],
    },
    { isDemo: true },
    db,
  );

  // tekercsesemények: mérés, szárítás, nyomtatás – a nem mért tekercsek maradéka szándékosan üres marad
  const [basic1, basic2, petg1, silk1] = p1.spoolIds;
  const [asa1, pacf1, tpu1] = p2.spoolIds;
  addSpoolEvent(
    basic1,
    {
      type: "status",
      at: "2026-09-20",
      newStatus: "open",
      note: null,
      remainingG: null,
      usedG: null,
      isEstimate: false,
      dryTempC: null,
      dryHours: null,
    },
    db,
  );
  addSpoolEvent(
    basic1,
    {
      type: "print_use",
      at: "2026-09-28",
      usedG: 310,
      note: "DEMO: szeletelő szerinti fogyás",
      remainingG: null,
      isEstimate: false,
      dryTempC: null,
      dryHours: null,
      newStatus: null,
    },
    db,
  );
  addSpoolEvent(
    basic1,
    {
      type: "measure",
      at: "2026-10-30",
      remainingG: 142,
      note: "DEMO: mérlegen mérve, tekercs tömege levonva",
      usedG: null,
      isEstimate: false,
      dryTempC: null,
      dryHours: null,
      newStatus: null,
    },
    db,
  );
  addSpoolEvent(
    petg1,
    {
      type: "dry",
      at: "2026-10-02",
      dryTempC: 65,
      dryHours: 6,
      note: "DEMO: szárító, A zóna",
      remainingG: null,
      usedG: null,
      isEstimate: false,
      newStatus: null,
    },
    db,
  );
  addSpoolEvent(
    petg1,
    {
      type: "print_use",
      at: "2026-10-03",
      usedG: 420,
      note: null,
      remainingG: null,
      isEstimate: false,
      dryTempC: null,
      dryHours: null,
      newStatus: null,
    },
    db,
  );
  addSpoolEvent(
    silk1,
    {
      type: "status",
      at: "2026-10-10",
      newStatus: "open",
      note: null,
      remainingG: null,
      usedG: null,
      isEstimate: false,
      dryTempC: null,
      dryHours: null,
    },
    db,
  );
  addSpoolEvent(
    silk1,
    {
      type: "measure",
      at: "2026-10-18",
      remainingG: 0,
      note: "DEMO: elfogyott",
      usedG: null,
      isEstimate: false,
      dryTempC: null,
      dryHours: null,
      newStatus: null,
    },
    db,
  );
  addSpoolEvent(
    silk1,
    {
      type: "status",
      at: "2026-10-18",
      newStatus: "empty",
      note: null,
      remainingG: null,
      usedG: null,
      isEstimate: false,
      dryTempC: null,
      dryHours: null,
    },
    db,
  );
  addSpoolEvent(
    pacf1,
    {
      type: "dry",
      at: "2026-10-28",
      dryTempC: 80,
      dryHours: 12,
      note: "DEMO: első felbontás előtt",
      remainingG: null,
      usedG: null,
      isEstimate: false,
      newStatus: null,
    },
    db,
  );
  addSpoolEvent(
    pacf1,
    {
      type: "print_use",
      at: "2026-10-29",
      usedG: 180,
      note: null,
      remainingG: null,
      isEstimate: false,
      dryTempC: null,
      dryHours: null,
      newStatus: null,
    },
    db,
  );
  // nyitott, de soha nem mért tekercs → a maradék ismeretlen marad
  updateSpool(
    tpu1,
    {
      status: "open",
      initialWeightG: 1000,
      remainingG: null,
      remainingOrigin: null,
      receivedAt: "2026-10-27",
      openedAt: "2026-11-01",
      location: "Szárazdoboz 2",
      storageMethod: "Szárazdoboz szilikagéllel",
      moistureState: null,
      notes: "DEMO: még nem mértem",
    },
    db,
  );
  void basic2;
  void asa1;
  void p3;
}
