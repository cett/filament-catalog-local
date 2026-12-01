import { describe, expect, it } from "vitest";
import { familyFromMaterial, isHttpUrl, norm, stripDiacritics } from "@/lib/normalize";

describe("stripDiacritics and norm: comparison text", () => {
  it("drops accents and folds case", () => {
    expect(stripDiacritics("Árvíztűrő")).toBe("Arvizturo");
    expect(norm("Árvíztűrő Tükörfúrógép")).toBe("arvizturo tukorfurogep");
  });

  it("collapses punctuation and spacing into single spaces, keeping plus signs", () => {
    expect(norm("  PLA+  /  Pro--Blue!  ")).toBe("pla+ pro blue");
  });

  it("turns a dot, an underscore and a slash into a space as well: only letters, digits and the plus sign are kept", () => {
    expect(norm("v1.5-pro")).toBe("v1 5 pro");
    expect(norm("a_b/c.d")).toBe("a b c d");
    expect(norm("1.75 mm")).toBe("1 75 mm");
    expect(norm("..x..")).toBe("x");
  });

  it("treats a missing value as the empty string", () => {
    expect(norm(null)).toBe("");
    expect(norm(undefined)).toBe("");
    expect(norm("")).toBe("");
  });

  it("stringifies a non-string input", () => {
    expect(norm(42 as unknown as string)).toBe("42");
  });
});

describe("isHttpUrl", () => {
  it("accepts http and https only", () => {
    expect(isHttpUrl("https://example.org/a?b=1")).toBe(true);
    expect(isHttpUrl("http://example.org")).toBe(true);
    expect(isHttpUrl("ftp://example.org/file")).toBe(false);
    expect(isHttpUrl("javascript:alert(1)")).toBe(false);
  });

  it("rejects a string that is not a URL at all", () => {
    expect(isHttpUrl("not a url")).toBe(false);
    expect(isHttpUrl("")).toBe(false);
  });
});

describe("familyFromMaterial: the material family from a manufacturer's name", () => {
  it.each([
    ["PLA+", "PLA+"],
    ["Tough PLA", "PLA+"],
    ["PLA Pro", "PLA+"],
    ["PLA", "PLA"],
    ["PCTG", "PCTG"],
    ["PETG", "PETG"],
    ["PET-G", "PETG"],
    ["ASA", "ASA"],
    ["ABS", "ABS"],
    ["TPU 95A", "TPU"],
    ["TPE", "TPE"],
    ["TPC", "TPE"],
    ["Nylon 12", "PA/Nylon"],
    ["PA12 CF", "Kompozit"],
    ["PAHT", "PA/Nylon"],
    ["PPS", "PPS"],
    ["PVA", "PVA"],
    ["BVOH", "PVA"],
    ["PVB", "PVB"],
    ["HIPS", "HIPS"],
    ["PC", "PC"],
    ["Polycarbonate", "PC"],
    ["PP", "PP"],
    ["PET", "PET"],
  ])("%s is %s", (raw, family) => {
    expect(familyFromMaterial(raw)).toBe(family);
  });

  it.each(["PLA Plus", "PLA PLUS", "pla plus", "PLAPLUS", "Polymaker PLA Plus 1.75"])("%s is PLA+, spelled with the word", (raw) => {
    expect(familyFromMaterial(raw)).toBe("PLA+");
  });

  it("puts a reinforced or wood/metal/stone-filled material in the composite family first", () => {
    expect(familyFromMaterial("PLA-CF")).toBe("Kompozit");
    expect(familyFromMaterial("PETG Carbon")).toBe("Kompozit");
    expect(familyFromMaterial("PLA Wood")).toBe("Kompozit");
    expect(familyFromMaterial("ABS Marble")).toBe("Kompozit");
  });

  it("answers Egyéb for an empty or unknown name", () => {
    expect(familyFromMaterial(null)).toBe("Egyéb");
    expect(familyFromMaterial("   ")).toBe("Egyéb");
    expect(familyFromMaterial("Mystery resin")).toBe("Egyéb");
  });

  it("does not match a family inside a longer word", () => {
    // "PAPER" has PA inside a word; it must not become PA/Nylon
    expect(familyFromMaterial("PAPER")).toBe("Egyéb");
  });
});
