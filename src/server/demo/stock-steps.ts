import type { DBX } from "@/db/client";
import { addSpoolEvent, createPurchase, updateSpool } from "../stock";
import type { SystemCurrency } from "@/lib/system-currency";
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

/** The demo amounts of one system currency: the same purchases in every currency, nothing converted. */
interface DemoAmounts {
  /** unit prices */
  plaBasic: number;
  petg: number;
  plaSilk: number;
  plaMatte: number;
  asa: number;
  pacf: number;
  /** the first purchase: shipping, discount and the order total */
  shipping1: number;
  discount1: number;
  total1: number;
  /** the second purchase: shipping */
  shipping2: number;
  /** the third purchase: shipping and the order total */
  shipping3: number;
  total3: number;
}

// HUF keeps the first demo values; EUR and USD are the same purchases at the prices of their currency. The order totals are the
// sums of their items (the first one without shipping and discount, as before).
const DEMO_AMOUNTS: Record<SystemCurrency, DemoAmounts> = {
  HUF: {
    plaBasic: 6490,
    petg: 6990,
    plaSilk: 7490,
    plaMatte: 6990,
    asa: 9990,
    pacf: 15990,
    shipping1: 1990,
    discount1: 1500,
    total1: 27460,
    shipping2: 2690,
    shipping3: 0,
    total3: 13980,
  },
  EUR: {
    plaBasic: 16.9,
    petg: 17.9,
    plaSilk: 19.9,
    plaMatte: 17.9,
    asa: 24.9,
    pacf: 39.9,
    shipping1: 4.9,
    discount1: 3.9,
    total1: 71.6,
    shipping2: 6.9,
    shipping3: 0,
    total3: 35.8,
  },
  USD: {
    plaBasic: 17.9,
    petg: 18.9,
    plaSilk: 20.9,
    plaMatte: 18.9,
    asa: 26.9,
    pacf: 42.9,
    shipping1: 5.4,
    discount1: 4.1,
    total1: 75.6,
    shipping2: 7.4,
    shipping3: 0,
    total3: 37.8,
  },
};

/** The demo purchases and their spool events: the steps of loadDemo that follow the profiles, moved here unchanged. */
export function loadStock(ids: DemoProfileIds, db: DBX): void {
  const { plaBasic, plaSilk, petg, asa, pacf, tpu, plaMatte } = ids;
  // the demo purchases are in the system currency (HUF by default): a purchase in another currency is refused
  const currency = getSystemCurrency(db);
  const a = DEMO_AMOUNTS[currency];

  const p1 = createPurchase(
    {
      purchasedAt: "2026-09-14",
      seller: "DEMO Filament Bolt",
      orderReference: "DEMO-1001",
      currency,
      shippingTotal: a.shipping1,
      discountTotal: a.discount1,
      orderTotal: a.total1,
      sourceKind: "manual",
      sourceReference: null,
      notes: "DEMO vásárlás",
      receivedAt: "2026-09-17",
      location: "Polc A / 1. doboz",
      items: [
        { profileId: plaBasic, variant: null, quantity: 2, unitPrice: a.plaBasic, shippingShare: null, discountShare: null },
        { profileId: petg, variant: null, quantity: 1, unitPrice: a.petg, shippingShare: null, discountShare: null },
        { profileId: plaSilk, variant: null, quantity: 1, unitPrice: a.plaSilk, shippingShare: null, discountShare: null },
      ],
    },
    { isDemo: true },
    db,
  );
  const p2 = createPurchase(
    {
      purchasedAt: "2026-10-22",
      seller: "DEMO Mérnöki Anyagok Kft.",
      sellerUrl: "https://shop.example/demo",
      orderReference: "DEMO-2040",
      currency,
      shippingTotal: a.shipping2,
      discountTotal: null,
      orderTotal: null,
      sourceKind: "manual",
      sourceReference: null,
      notes: "DEMO vásárlás – a rendelés végösszege nem ismert",
      receivedAt: "2026-10-27",
      location: "Szárazdoboz 2",
      items: [
        { profileId: asa, variant: null, quantity: 1, unitPrice: a.asa, shippingShare: null, discountShare: null },
        { profileId: pacf, variant: "0,5 kg", quantity: 1, unitPrice: a.pacf, shippingShare: null, discountShare: null },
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
      shippingTotal: a.shipping3,
      discountTotal: null,
      orderTotal: a.total3,
      sourceKind: "manual",
      sourceReference: null,
      notes: "DEMO vásárlás",
      receivedAt: "2026-11-08",
      location: "Polc A / 2. doboz",
      items: [{ profileId: plaMatte, variant: null, quantity: 2, unitPrice: a.plaMatte, shippingShare: null, discountShare: null }],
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
      note: "DEMO: Tartó v2",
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
      note: "DEMO: Próbakocka",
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
