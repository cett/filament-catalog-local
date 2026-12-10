import { describe, expect, it } from "vitest";
import { TUTTIRIAL } from "@/data/tuttirial";
import { MATERIAL_FAMILIES } from "@/lib/fields";
import { hygroscopicLevel, type HygroscopicLevel } from "@/lib/drying";

// Two knowledge bases: the hygroscopicity level of a family (src/lib/drying.ts) and the moisture rating of the Tuttirial entries
// (r[4], 1 to 5, src/data/tuttirial.ts). They are written by hand and can drift apart. These cells pin them against each other:
// a change in one of them fails here until the other is revisited, and every difference is listed with its reason.

/** The Tuttirial moisture rating (r[4]) -> the level it stands for. 1 means no level at all. */
const RATING_LEVEL: Readonly<Record<number, HygroscopicLevel | null>> = { 1: null, 2: "low", 3: "medium", 4: "high", 5: "very_high" };

const entryOf = (id: string) => {
  const e = TUTTIRIAL.find((x) => x.id === id);
  if (!e) throw new Error(`no Tuttirial entry "${id}"`);
  return e;
};
const levelOfRating = (id: string) => RATING_LEVEL[entryOf(id).r[4]] ?? null;
const levelOfFamily = (family: string) => hygroscopicLevel({ materialFamily: family });

/** Families whose level matches the Tuttirial entry that represents them. */
const REPRESENTATIVES: readonly { family: string; entryId: string }[] = [
  { family: "PLA", entryId: "pla" },
  { family: "PLA+", entryId: "pla-plus" },
  { family: "PETG", entryId: "petg" },
  { family: "PCTG", entryId: "pctg" },
  { family: "ABS", entryId: "abs" },
  { family: "ASA", entryId: "asa" },
  { family: "HIPS", entryId: "hips" },
  { family: "PVB", entryId: "pvb" },
  { family: "TPE", entryId: "tpe-peba" },
  { family: "TPU", entryId: "tpu-95a" },
  { family: "PC", entryId: "pc" },
  { family: "PVA", entryId: "pva" },
  { family: "PA/Nylon", entryId: "pa6" },
];

/** Documented differences: the family level is not the rating of this entry, on purpose. Each one must still differ. */
const EXCEPTIONS: readonly { family: string; entryId: string; reason: string }[] = [
  {
    family: "PET",
    entryId: "pet-cf",
    reason:
      "owner compromise, 2026-12-10: PET absorbs little water, so medium (7 days) instead of the high of the old map; the Tuttirial has only PET-CF, a composite, rated 2",
  },
  {
    family: "PA/Nylon",
    entryId: "pa12",
    reason: "the family level follows PA6 (rating 5) on purpose: a polyamide family is one level; PA12 is rated 3",
  },
];

/** Families with no level, pinned: the Tuttirial rates them 1 (no drying warning would be a false alarm). */
const PINNED_NO_LEVEL: readonly { family: string; entryId: string; reason: string }[] = [
  { family: "PP", entryId: "pp", reason: "Tuttirial rating 1: a drying warning would be a false alarm" },
  { family: "PPS", entryId: "pps-cf", reason: "Tuttirial rating 1 (the entry is PPS-CF): a drying warning would be a false alarm" },
];

/** Families decided by their raw name, or with no drying meaning: they are not in the tables above. */
const DECIDED_BY_NAME = ["Kompozit", "Egyéb"];

describe("the family levels agree with the Tuttirial moisture ratings", () => {
  it.each(REPRESENTATIVES)("$family is the level of its Tuttirial entry $entryId", ({ family, entryId }) => {
    const entry = entryOf(entryId);
    expect(entry.family, `Tuttirial entry ${entryId} is no longer family ${family}: revisit the table`).toBe(family);
    const actual = levelOfFamily(family);
    const expected = levelOfRating(entryId);
    expect(
      actual,
      `${family} is ${actual} but Tuttirial ${entryId} rates ${entry.r[4]} (${expected}): revisit the other knowledge base`,
    ).toBe(expected);
  });

  it.each(EXCEPTIONS)("$family differs from $entryId on purpose: $reason", ({ family, entryId }) => {
    const actual = levelOfFamily(family);
    const rated = levelOfRating(entryId);
    expect(actual, `${family} is ${actual}, the same as Tuttirial ${entryId} (${rated}): the exception is stale, remove it`).not.toBe(
      rated,
    );
  });

  it.each(PINNED_NO_LEVEL)("$family has no level, as Tuttirial $entryId (rating 1) says: $reason", ({ family, entryId }) => {
    expect(entryOf(entryId).r[4]).toBe(1);
    expect(
      levelOfFamily(family),
      `${family} has a level now, but Tuttirial ${entryId} rates 1: revisit the other knowledge base`,
    ).toBeNull();
  });
});

describe("every family has a decision in the tables", () => {
  const decided = new Set([
    ...REPRESENTATIVES.map((r) => r.family),
    ...EXCEPTIONS.map((e) => e.family),
    ...PINNED_NO_LEVEL.map((p) => p.family),
    ...DECIDED_BY_NAME,
  ]);

  it("a family that has a level is in the tables: adding a family without a decision fails", () => {
    const levelled = MATERIAL_FAMILIES.filter((f) => levelOfFamily(f) !== null);
    const undecided = levelled.filter((f) => !decided.has(f));
    expect(undecided, "levelled families without a Tuttirial comparison or a pinned reason").toEqual([]);
  });

  it("every family of the app has a decision: a table row, a pinned reason, or decided by its name", () => {
    const undecided = MATERIAL_FAMILIES.filter((f) => !decided.has(f));
    expect(undecided, "families without a decision (add a table row, or pin it with a reason)").toEqual([]);
  });

  it("the tables only name families the app stores", () => {
    const known: readonly string[] = MATERIAL_FAMILIES;
    const unknown = [...decided].filter((f) => !known.includes(f));
    expect(unknown).toEqual([]);
  });

  it("the tables only name Tuttirial entries that exist", () => {
    for (const { entryId } of [...REPRESENTATIVES, ...EXCEPTIONS, ...PINNED_NO_LEVEL]) {
      expect(
        TUTTIRIAL.some((x) => x.id === entryId),
        `Tuttirial entry "${entryId}" does not exist`,
      ).toBe(true);
    }
  });
});
