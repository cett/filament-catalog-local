// The colour of the status line after an import. It is red (err) only when the import brought in nothing at all and there is at
// least one error line. Error lines beside something that came in (a profile, a purchase or a spool) are a warning on a partial
// success, so the line stays neutral (ok). The rule is pinned twice: on the pure function with every combination, and through
// the real import action with real files, so a change of the wiring in the action is caught too.
import { beforeAll, describe, expect, it, vi } from "vitest";
import { importFileAction } from "@/app/actions";
import { tFor } from "@/i18n/core";
import { exportJson, importFlashKind } from "@/server/export";
import { createProfile } from "@/server/profiles";
import { setSetting } from "@/server/settings";
import { createPurchase, deletePurchase } from "@/server/stock";
import { getDb } from "@/db/client";
import { profile } from "./helpers";

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));

const en = tFor("en");
beforeAll(() => setSetting("language", "en"));

const ERR = ["some error line"];

describe("importFlashKind: red only when nothing came in and there is an error line", () => {
  it("errors and nothing imported is red, whatever the kind of error", () => {
    expect(importFlashKind({ created: 0, purchases: 0, spools: 0, errors: ERR })).toBe("err");
    expect(importFlashKind({ created: 0, purchases: 0, spools: 0, errors: [...ERR, ...ERR, ...ERR] })).toBe("err");
  });

  it("errors beside a profile, a purchase or a spool that came in are not red, each of the three on its own", () => {
    expect(importFlashKind({ created: 1, purchases: 0, spools: 0, errors: ERR })).toBe("ok");
    expect(importFlashKind({ created: 0, purchases: 1, spools: 0, errors: ERR })).toBe("ok");
    expect(importFlashKind({ created: 0, purchases: 0, spools: 1, errors: ERR })).toBe("ok");
    expect(importFlashKind({ created: 5, purchases: 4, spools: 3, errors: ERR })).toBe("ok");
  });

  it("no error is never red, also when nothing new came in (everything was already stored)", () => {
    expect(importFlashKind({ created: 0, purchases: 0, spools: 0, errors: [] })).toBe("ok");
    expect(importFlashKind({ created: 2, purchases: 1, spools: 1, errors: [] })).toBe("ok");
  });
});

async function redirectOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    const m = /^REDIRECT:(.*)$/.exec((e as Error).message);
    if (m) return m[1];
    throw e;
  }
  throw new Error("expected a redirect");
}
const fileForm = (name: string, text: string) => {
  const fd = new FormData();
  fd.append("file", new File([text], name));
  return fd;
};
const flash = (url: string) => {
  const m = /^\/data\?(ok|err)=(.*)$/.exec(url);
  if (!m) throw new Error(`not a data flash: ${url}`);
  return { kind: m[1], msg: decodeURIComponent(m[2]) };
};

const HEAD = "manufacturer;product_name;material_family;color_name\n";

describe("the import action: the colour follows the rule", () => {
  it("a CSV with no usable row is red: every row has an error and nothing came in", async () => {
    const out = flash(await redirectOf(importFileAction(fileForm("p.csv", HEAD + "FlashCo;;PLA;Red\n"))));
    expect(out.kind).toBe("err");
  });

  it("a CSV with a missing column is red", async () => {
    const out = flash(await redirectOf(importFileAction(fileForm("p.csv", "manufacturer;color_name\nFlashCo;Red\n"))));
    expect(out.kind).toBe("err");
    expect(out.msg).toContain(en("import.error.missingColumn", { column: "product_name" }));
  });

  it("a JSON file that is not an export is red", async () => {
    const out = flash(await redirectOf(importFileAction(fileForm("export.json", '{"not":"an export"}'))));
    expect(out.kind).toBe("err");
  });

  it("a CSV with one good row and one bad row is a partial success: not red, the error line is in the message", async () => {
    const csv = HEAD + "FlashCo;Flash PLA;PLA;Green\nFlashCo;;PLA;Blue\n";
    const out = flash(await redirectOf(importFileAction(fileForm("p.csv", csv))));
    expect(out.kind).toBe("ok");
    expect(out.msg).toContain("Row 3:");
  });

  it("a restore whose profiles already exist, with a purchase that lost its shop address, is not red", async () => {
    const pid = createProfile(profile({ sku: "FLASH-PLA", colorName: "Flash" }));
    createPurchase({
      purchasedAt: "2026-08-01",
      seller: "Flash Shop",
      sellerUrl: "https://flash.example/",
      orderReference: "FLASH-1",
      currency: "HUF",
      shippingTotal: null,
      discountTotal: null,
      orderTotal: 500,
      sourceKind: "manual" as const,
      sourceReference: null,
      notes: null,
      receivedAt: null,
      location: null,
      items: [{ profileId: pid, variant: null, quantity: 1, unitPrice: 500, shippingShare: null, discountShare: null }],
    } as Parameters<typeof createPurchase>[0]);
    const json = JSON.parse(JSON.stringify(exportJson())) as {
      purchases: { ref: number; order_reference: string | null; seller_url?: string }[];
    };
    const pu = json.purchases.find((p) => p.order_reference === "FLASH-1")!;
    deletePurchase(pu.ref, getDb());
    pu.seller_url = "javascript:alert(1)";

    const out = flash(await redirectOf(importFileAction(fileForm("export.json", JSON.stringify(json)))));
    // the profile was there already (nothing created), the purchase came in, the shop address did not: a warning, not an error
    expect(out.kind).toBe("ok");
    expect(out.msg).toContain(en("import.error.shopUrlDropped", { ref: pu.ref, max: 2048 }));
  });

  it("the same file imported again brings nothing in and has no error: not red", async () => {
    const out = flash(await redirectOf(importFileAction(fileForm("export.json", JSON.stringify(exportJson())))));
    expect(out.kind).toBe("ok");
  });
});

// The purchase that is left out because the profile of one of its items is uncertain (`purchaseSkipped`): an error line the JSON
// import has always had. An uncertain profile is a stored one WITH a raw material name, met by an incoming one WITHOUT it.
type Doc = {
  profiles: { ref: number; fields: Record<string, unknown> }[];
  purchases: { ref: number; order_reference: string | null; items: { profile_ref: number }[] }[];
};
function purchaseOn(profileId: number, reference: string) {
  return createPurchase({
    purchasedAt: "2026-08-02",
    seller: "Flash Shop",
    sellerUrl: null,
    orderReference: reference,
    currency: "HUF",
    shippingTotal: null,
    discountTotal: null,
    orderTotal: 700,
    sourceKind: "manual" as const,
    sourceReference: null,
    notes: null,
    receivedAt: null,
    location: null,
    items: [{ profileId, variant: null, quantity: 1, unitPrice: 700, shippingShare: null, discountShare: null }],
  } as Parameters<typeof createPurchase>[0]);
}
const docOfDatabase = () => JSON.parse(JSON.stringify(exportJson())) as Doc;
const purchaseOfDoc = (doc: Doc, reference: string) => doc.purchases.find((p) => p.order_reference === reference)!;
const makeUncertain = (doc: Doc, pu: Doc["purchases"][number]) => {
  const prof = doc.profiles.find((x) => x.ref === pu.items[0].profile_ref)!;
  delete prof.fields.material_name_raw;
};

describe("the import action: a purchase left out for an uncertain profile", () => {
  it("is red when it is all that happened: nothing came in and the line names the purchase", async () => {
    const pid = createProfile(
      profile({ brand: "FlashUncertainA", manufacturer: "FlashUncertainA", sku: null, materialNameRaw: "PLA", colorName: "Amber" }),
    );
    purchaseOn(pid, "FLASH-UNC-A");
    const doc = docOfDatabase();
    const pu = purchaseOfDoc(doc, "FLASH-UNC-A");
    deletePurchase(pu.ref, getDb());
    makeUncertain(doc, pu);

    const out = flash(await redirectOf(importFileAction(fileForm("export.json", JSON.stringify(doc)))));
    expect(out.kind).toBe("err");
    expect(out.msg).toContain(en("import.error.purchaseSkipped", { ref: pu.ref, spools: 1 }));
  });

  it("is not red when another purchase of the same file came in: a partial success with an error line", async () => {
    const uncertainProfile = createProfile(
      profile({ brand: "FlashUncertainB", manufacturer: "FlashUncertainB", sku: null, materialNameRaw: "PLA", colorName: "Teal" }),
    );
    const keptProfile = createProfile(profile({ brand: "FlashKeptB", manufacturer: "FlashKeptB", sku: "FLASH-KEPT-B", colorName: "Plum" }));
    purchaseOn(uncertainProfile, "FLASH-UNC-B");
    purchaseOn(keptProfile, "FLASH-KEPT-B");
    const doc = docOfDatabase();
    const left = purchaseOfDoc(doc, "FLASH-UNC-B");
    deletePurchase(left.ref, getDb());
    deletePurchase(purchaseOfDoc(doc, "FLASH-KEPT-B").ref, getDb());
    makeUncertain(doc, left);

    const out = flash(await redirectOf(importFileAction(fileForm("export.json", JSON.stringify(doc)))));
    expect(out.kind).toBe("ok");
    expect(out.msg).toContain(en("import.error.purchaseSkipped", { ref: left.ref, spools: 1 }));
    expect(out.msg).toContain("1 purchases");
  });
});
