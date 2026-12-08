import { describe, expect, it } from "vitest";
import { createProfile, updateProfile } from "@/server/profiles";
import { searchProfileIds } from "@/server/search";
import { profile } from "./helpers";

// The search index is built from EVERY non-boolean value in FIELDS, so the structured fields (tags, EAN codes, swatch hex list,
// country code) are findable without a dedicated indexing step. These tests pin that: a later change to reindexProfile that
// skips a field type would silently take the tag, EAN or country search away. The names here are unique words so other cells
// of the suite do not collide with them.
let n = 0;
const uniq = (p: string) => `${p}${++n}x`;
const ids = (q: string) => searchProfileIds(q) ?? [];
const make = (over: Parameters<typeof profile>[0]) => {
  const b = uniq("SrchBrand");
  return createProfile(
    profile({ brand: b, manufacturer: b, productName: uniq("SrchProduct"), sku: uniq("SRCH-"), materialNameRaw: null, ...over }),
  );
};

describe("search finds the structured fields", () => {
  it("a tag is found by the whole tag and by a prefix; a profile without it is not", () => {
    const tag = uniq("silkyglow");
    const hit = make({ tags: `${tag}, other` });
    const miss = make({ tags: "unrelated" });
    expect(ids(tag)).toContain(hit);
    expect(ids(tag)).not.toContain(miss);
    expect(ids(tag.slice(0, 6))).toContain(hit); // prefix match, as the catalog search types it
  });

  it("every tag of a profile is searchable, not only the first", () => {
    const a = uniq("tagfirst");
    const b = uniq("taglast");
    const id = make({ tags: `${a}, ${b}` });
    expect(ids(a)).toContain(id);
    expect(ids(b)).toContain(id);
    expect(ids(`${a} ${b}`)).toContain(id); // both words must hit the same profile
  });

  it("an EAN is found by the full code, for both the profile EANs and the refill EANs", () => {
    const hit = make({ eans: "4006381333931", eansRefill: "5901234123457" });
    const miss = make({ eans: "9780201379624" });
    expect(ids("4006381333931")).toContain(hit);
    expect(ids("5901234123457")).toContain(hit);
    expect(ids("4006381333931")).not.toContain(miss);
    expect(ids("9780201379624")).toContain(miss);
  });

  it("a colour swatch hex is found whatever the case of the query", () => {
    const hit = make({ colorHexes: "#A1B2C3,#D4E5F6" });
    const miss = make({ colorHexes: "#111111,#222222" });
    expect(ids("a1b2c3")).toContain(hit);
    expect(ids("D4E5F6")).toContain(hit);
    expect(ids("a1b2c3")).not.toContain(miss);
  });

  it("a country code is found; another country is not", () => {
    const lk = make({ countryOfOrigin: "LK" });
    const se = make({ countryOfOrigin: "SE" });
    expect(ids("lk")).toContain(lk);
    expect(ids("lk")).not.toContain(se);
    expect(ids("SE")).toContain(se);
  });

  it("known boundary: the country NAME is not indexed (the code is), a name search is a separate feature", () => {
    const id = make({ countryOfOrigin: "LK" });
    expect(ids("Sri Lanka")).not.toContain(id);
  });

  it("tri-state markers are not searchable text: a true or false value adds no word", () => {
    const tag = uniq("flagprobe");
    const id = make({ tags: tag, translucent: true, glow: true, isRefill: true });
    // the tag finds it; the stored boolean must not leak a word like "true" into the index of this profile
    expect(ids(tag)).toContain(id);
    expect(ids("true")).not.toContain(id);
  });
});

describe("the index follows an edit of a structured field", () => {
  it("after the tag changes the old tag no longer finds the profile and the new one does", () => {
    const oldTag = uniq("oldtag");
    const newTag = uniq("newtag");
    const b = uniq("SrchEdit");
    const values = profile({ brand: b, manufacturer: b, productName: uniq("SrchEditProduct"), sku: uniq("SRCH-"), materialNameRaw: null });
    const id = createProfile({ ...values, tags: oldTag });
    expect(ids(oldTag)).toContain(id);
    updateProfile(id, { ...values, tags: newTag });
    expect(ids(oldTag)).not.toContain(id);
    expect(ids(newTag)).toContain(id);
  });

  it("clearing the EANs takes the profile out of the EAN search", () => {
    const b = uniq("SrchClear");
    const values = profile({ brand: b, manufacturer: b, productName: uniq("SrchClearProduct"), sku: uniq("SRCH-"), materialNameRaw: null });
    const id = createProfile({ ...values, eans: "8712345678904" });
    expect(ids("8712345678904")).toContain(id);
    updateProfile(id, { ...values, eans: "" });
    expect(ids("8712345678904")).not.toContain(id);
  });
});
