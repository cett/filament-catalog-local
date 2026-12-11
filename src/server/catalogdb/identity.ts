// The identity of a profile as the matching rule (`matchProfile`) wants it, built from profile field values. ONE function for both
// sides of the "already there" rule: the catalogue pre-fill of a result row (the list) and the values of a save (the re-check), so
// the two can never disagree about what is compared.
import type { ProfileFieldKey } from "@/lib/fields";
import type { Identity } from "@/server/match";

/** The identity the matching rule compares, from profile field values (the catalogue pre-fill, or the values of a save). */
export function identityOf(v: Partial<Record<ProfileFieldKey, unknown>>): Identity {
  const text = (k: ProfileFieldKey): string | null => {
    const x = v[k];
    return typeof x === "string" && x.trim() !== "" ? x : null;
  };
  const num = (k: ProfileFieldKey): number | null => {
    const x = v[k];
    if (typeof x === "number") return Number.isFinite(x) ? x : null;
    if (typeof x === "string" && x.trim() !== "" && Number.isFinite(Number(x.replace(",", ".")))) return Number(x.replace(",", "."));
    return null;
  };
  const manufacturer = text("manufacturer") ?? "";
  return {
    brand: text("brand") ?? manufacturer,
    manufacturer,
    product_name: text("productName") ?? "",
    sku: text("sku"),
    material: text("materialNameRaw"),
    material_family: text("materialFamily"),
    color: text("colorName"),
    diameter_mm: num("diameterMm"),
    net_weight_g: num("netWeightG"),
  };
}
