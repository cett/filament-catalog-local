// @vitest-environment jsdom
import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PurchaseForm, type ProfileOption, type PurchaseEditInit } from "@/components/purchase-form";
import { tFor } from "@/i18n/core";
import type { PurchaseSuggestions } from "@/server/stock/purchase-suggestions";
import { renderLocalized } from "./ui-helpers";

// The suggestions of the purchase form: the drop-down lists of the seller and the location, and the shop address that follows
// the seller in the new form until the user types in it. The lists are the server's answer; the form only shows them.
vi.mock("@/app/actions", () => ({
  createPurchaseAction: vi.fn(async () => ({ errors: [] as string[] })),
  previewPurchaseUpdateAction: vi.fn(async () => ({ errors: [] as string[] })),
}));
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));

const t = tFor("en");
const PROFILES: ProfileOption[] = [{ id: 1, label: "Acme PLA · black", search: "acme pla black", netWeightG: 1000 }];
const SUGGESTIONS: PurchaseSuggestions = {
  sellers: ['Shop "A"', "Shop <B>", "Shop C"],
  locations: ["Shelf 1", "Box & 2"],
  sellerUrls: { 'shop "a"': "https://a.example/", "shop c": "https://c.example/" },
};

const sellerInput = (c: HTMLElement) => c.querySelector<HTMLInputElement>('input[name="seller"]')!;
const urlInput = (c: HTMLElement) => c.querySelector<HTMLInputElement>('input[name="sellerUrl"]')!;
const optionValues = (c: HTMLElement, id: string) =>
  Array.from(c.querySelectorAll<HTMLOptionElement>(`datalist#${id} option`)).map((o) => o.value);

describe("the purchase form: the drop-down lists", () => {
  it("the seller and location inputs point at their lists, and the options hold the values in the given order", () => {
    const { container } = renderLocalized(
      <PurchaseForm systemCurrency="HUF" profiles={PROFILES} today="2026-12-01" suggestions={SUGGESTIONS} />,
      "en",
    );
    expect(sellerInput(container).getAttribute("list")).toBe("sug-seller");
    expect(optionValues(container, "sug-seller")).toEqual(['Shop "A"', "Shop <B>", "Shop C"]);
    expect(screen.getByLabelText(t("purchase.form.location")).getAttribute("list")).toBe("sug-location");
    expect(optionValues(container, "sug-location")).toEqual(["Shelf 1", "Box & 2"]);
  });

  it("without the suggestions there is no list attribute and no datalist", () => {
    const { container } = renderLocalized(<PurchaseForm systemCurrency="HUF" profiles={PROFILES} today="2026-12-01" />, "en");
    expect(sellerInput(container).hasAttribute("list")).toBe(false);
    expect(screen.getByLabelText(t("purchase.form.location")).hasAttribute("list")).toBe(false);
    expect(container.querySelector("datalist")).toBeNull();
  });

  it("an empty list gives no list attribute and no datalist", () => {
    const { container } = renderLocalized(
      <PurchaseForm
        systemCurrency="HUF"
        profiles={PROFILES}
        today="2026-12-01"
        suggestions={{ sellers: [], locations: [], sellerUrls: {} }}
      />,
      "en",
    );
    expect(sellerInput(container).hasAttribute("list")).toBe(false);
    expect(container.querySelector("datalist")).toBeNull();
  });

  it("the shop address field is a plain text input with the URL keyboard hint", () => {
    const { container } = renderLocalized(<PurchaseForm systemCurrency="HUF" profiles={PROFILES} today="2026-12-01" />, "en");
    expect(urlInput(container).getAttribute("type")).toBe("text");
    expect(urlInput(container).getAttribute("inputmode")).toBe("url");
    expect(screen.getByLabelText(t("purchase.form.sellerUrl"))).toBe(urlInput(container));
  });
});

describe("the purchase form: the shop address prefill (new form)", () => {
  const newForm = () =>
    renderLocalized(<PurchaseForm systemCurrency="HUF" profiles={PROFILES} today="2026-12-01" suggestions={SUGGESTIONS} />, "en");

  it("picking a seller with a URL starts the field from it", () => {
    const { container } = newForm();
    fireEvent.change(sellerInput(container), { target: { value: 'Shop "A"' } });
    expect(urlInput(container).value).toBe("https://a.example/");
  });

  it("changing to another seller follows: its URL, or empty when it has none", () => {
    const { container } = newForm();
    fireEvent.change(sellerInput(container), { target: { value: 'Shop "A"' } });
    fireEvent.change(sellerInput(container), { target: { value: "Shop C" } });
    expect(urlInput(container).value).toBe("https://c.example/");
    fireEvent.change(sellerInput(container), { target: { value: "Shop <B>" } });
    expect(urlInput(container).value).toBe("");
  });

  it("a seller spelled differently still finds its URL (the key folds case and the ends)", () => {
    const { container } = newForm();
    fireEvent.change(sellerInput(container), { target: { value: "  SHOP C " } });
    expect(urlInput(container).value).toBe("https://c.example/");
  });

  it("once the user typed in the field, a later seller change does not overwrite it", () => {
    const { container } = newForm();
    fireEvent.change(sellerInput(container), { target: { value: 'Shop "A"' } });
    fireEvent.change(urlInput(container), { target: { value: "https://typed.example/" } });
    fireEvent.change(sellerInput(container), { target: { value: "Shop C" } });
    expect(urlInput(container).value).toBe("https://typed.example/");
  });

  it("a name that is an Object.prototype member gets no URL", () => {
    const { container } = newForm();
    fireEvent.change(sellerInput(container), { target: { value: "constructor" } });
    expect(urlInput(container).value).toBe("");
  });

  it("a seller named __proto__ gets no URL: the map has no such key, and the prototype is not read as a value", () => {
    const { container } = newForm();
    fireEvent.change(sellerInput(container), { target: { value: "__proto__" } });
    expect(urlInput(container).value).toBe("");
  });

  it("a __proto__ key the map holds as its own key is an ordinary entry and prefills its URL", () => {
    // JSON.parse makes "__proto__" an own property, the way a serialized answer from the server can carry it
    const sellerUrls = JSON.parse('{"__proto__":"https://proto.example/"}') as Record<string, string>;
    const { container } = renderLocalized(
      <PurchaseForm systemCurrency="HUF" profiles={PROFILES} today="2026-12-01" suggestions={{ ...SUGGESTIONS, sellerUrls }} />,
      "en",
    );
    fireEvent.change(sellerInput(container), { target: { value: "__proto__" } });
    expect(urlInput(container).value).toBe("https://proto.example/");
  });

  it("without the suggestions nothing is prefilled", () => {
    const { container } = renderLocalized(<PurchaseForm systemCurrency="HUF" profiles={PROFILES} today="2026-12-01" />, "en");
    fireEvent.change(sellerInput(container), { target: { value: 'Shop "A"' } });
    expect(urlInput(container).value).toBe("");
  });
});

describe("the purchase form: the shop address in the edit form", () => {
  const EDIT: PurchaseEditInit = {
    id: 7,
    header: {
      purchasedAt: "2026-11-20",
      seller: "Shop C",
      sellerUrl: "https://stored.example/",
      orderReference: "R-1",
      currency: "HUF",
      shippingTotal: "",
      discountTotal: "",
      orderTotal: "",
      notes: "",
    },
    items: [
      {
        id: 1,
        profileId: "1",
        variant: "",
        quantity: "1",
        unitPrice: "",
        shippingShare: "",
        discountShare: "",
        touchedCodes: [],
        minQuantity: 1,
      },
    ],
  };

  it("the stored URL is shown, and a seller change keeps it: the stored value is the user's from the start", () => {
    const { container } = renderLocalized(
      <PurchaseForm systemCurrency="HUF" profiles={PROFILES} today="2026-12-01" edit={EDIT} suggestions={SUGGESTIONS} />,
      "en",
    );
    expect(urlInput(container).value).toBe("https://stored.example/");
    fireEvent.change(sellerInput(container), { target: { value: "Shop C" } });
    expect(urlInput(container).value).toBe("https://stored.example/");
    fireEvent.change(sellerInput(container), { target: { value: "Shop <B>" } });
    expect(urlInput(container).value).toBe("https://stored.example/");
  });

  it("the lists do not change the stored values of the header", () => {
    const { container } = renderLocalized(
      <PurchaseForm systemCurrency="HUF" profiles={PROFILES} today="2026-12-01" edit={EDIT} suggestions={SUGGESTIONS} />,
      "en",
    );
    expect(sellerInput(container).value).toBe("Shop C");
    expect(container.querySelector<HTMLInputElement>('input[name="orderReference"]')!.value).toBe("R-1");
  });
});
