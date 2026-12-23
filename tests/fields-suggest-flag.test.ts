import { describe, expect, it } from "vitest";
import { FIELDS } from "@/lib/fields";

// The form offers earlier values only for these plain text fields. A later addition to the list is a visible change here.
const SUGGESTED = [
  "manufacturer",
  "brand",
  "productType",
  "materialNameRaw",
  "colorName",
  "transparency",
  "finish",
  "effect",
  "spoolMaterial",
  "spoolDimensions",
  "nozzleRequirement",
  "buildPlate",
  "adhesive",
  "enclosure",
];

describe("the suggestion flag of the field list", () => {
  it("the flagged keys are exactly the fourteen text fields of the list", () => {
    const flagged = FIELDS.filter((f) => f.suggest).map((f) => f.key);
    expect([...flagged].sort()).toEqual([...SUGGESTED].sort());
  });

  it("every flagged field is a plain text field", () => {
    for (const f of FIELDS.filter((f) => f.suggest)) {
      expect(f.type, f.key).toBe("text");
    }
  });

  it("the fields the brief leaves out are not flagged", () => {
    const notFlagged = ["productName", "sku", "colorCode", "colorDescription", "eans", "datasheetUrl", "description", "tags"];
    for (const key of notFlagged) {
      expect(FIELDS.find((f) => f.key === key)?.suggest, key).toBeUndefined();
    }
  });
});
