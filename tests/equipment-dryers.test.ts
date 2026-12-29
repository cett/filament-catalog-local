// Reference slice: see docs/reference-slice.md

import { beforeEach, describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { getDb, schema } from "@/db/client";
import { tFor } from "@/i18n/core";
import { AppError, translateError } from "@/i18n/errors";
import { addDryer, clearDryer, deleteDryer, getEquipment, listDryers, saveDryer, updateDryer } from "@/server/equipment";

/** The error key a call throws (AppError), or "none". A ZodError is reported as "zod". */
const keyOf = (fn: () => unknown): string => {
  try {
    fn();
  } catch (e) {
    if (e instanceof AppError) return e.key;
    if (e instanceof ZodError) return "zod";
    throw e;
  }
  return "none";
};
const defaultIds = () =>
  listDryers()
    .filter((d) => d.isDefault)
    .map((d) => d.id);

beforeEach(() => {
  getDb().delete(schema.dryerProfiles).run();
});

describe("több szárító-profil", () => {
  it("az első hozzáadott szárító az alapértelmezett, a többi nem", () => {
    const a = addDryer({ name: "Alpha" });
    const b = addDryer({ name: "Beta" });
    expect(a.isDefault).toBe(true);
    expect(b.isDefault).toBe(false);
    expect(listDryers().map((d) => [d.id, d.isDefault])).toEqual([
      [a.id, true],
      [b.id, false],
    ]);
  });

  it("az id szerint növekvő listában a mezők a listDryers alakjában vannak", () => {
    const a = addDryer({ name: "Alpha", minC: "40", maxC: "65", zones: "2", capacitySpools: "4", powerW: "300" });
    expect(listDryers()).toEqual([
      { id: a.id, isDefault: true, name: "Alpha", minC: 40, maxC: 65, zones: 2, capacitySpools: 4, powerW: 300 },
    ]);
  });

  it("a név kötelező: üres névvel addDryer ZodError-t dob és nem ír", () => {
    expect(keyOf(() => addDryer({}))).toBe("zod");
    expect(keyOf(() => addDryer({ name: "   " }))).toBe("zod");
    expect(listDryers()).toEqual([]);
  });

  it("default: true mindenki mást false-ra állít, pontosan egy aktív marad", () => {
    const a = addDryer({ name: "Alpha" });
    const b = addDryer({ name: "Beta" });
    const c = updateDryer(b.id, { default: true });
    expect(c.isDefault).toBe(true);
    expect(defaultIds()).toEqual([b.id]);
    expect(listDryers().find((d) => d.id === a.id)?.isDefault).toBe(false);
  });

  it("a részleges írás megtartja a nem adott mezőket, a null kiüríti", () => {
    const a = addDryer({ name: "Alpha", minC: "40", maxC: "65" });
    const u = updateDryer(a.id, { maxC: "80", minC: null });
    expect(u).toMatchObject({ name: "Alpha", minC: null, maxC: 80 });
  });

  it("minden mező üres írása elutasítva, és nem ír", () => {
    const a = addDryer({ name: "Alpha" });
    expect(keyOf(() => updateDryer(a.id, { name: null }))).toBe("zod");
    expect(listDryers()[0]?.name).toBe("Alpha");
    // the refusal is a message key, so the page reads it in the user's language
    let shown: string[] = [];
    try {
      updateDryer(a.id, { name: null });
    } catch (e) {
      shown = translateError(e, tFor("hu"));
    }
    expect(shown).toEqual(["Minden mező üres lenne: az eltávolításhoz használd a törlés műveletet"]);
  });

  it("alapértelmezett törlése után a legkisebb id-jű maradék lép elő", () => {
    const a = addDryer({ name: "Alpha" });
    const b = addDryer({ name: "Beta" });
    const c = addDryer({ name: "Gamma" });
    expect(deleteDryer(a.id)).toEqual({ deleted: true, unlinkedLocations: 0 });
    expect(defaultIds()).toEqual([b.id]);
    expect(listDryers().map((d) => d.id)).toEqual([b.id, c.id]);
  });

  it("a nem alapértelmezett törlése nem változtatja az alapértelmezettet", () => {
    const a = addDryer({ name: "Alpha" });
    const b = addDryer({ name: "Beta" });
    deleteDryer(b.id);
    expect(defaultIds()).toEqual([a.id]);
  });

  it("a nem alapértelmezett törlése akkor sem léptet elő, ha a törölt a legkisebb id: az alapértelmezett, a nagyobb id-jű, marad", () => {
    const a = addDryer({ name: "Alpha" });
    const b = addDryer({ name: "Beta" });
    const c = addDryer({ name: "Gamma" });
    updateDryer(c.id, { default: true });
    expect(defaultIds()).toEqual([c.id]);
    deleteDryer(a.id);
    expect(defaultIds()).toEqual([c.id]);
    expect(listDryers().map((d) => d.id)).toEqual([b.id, c.id]);
  });

  it("clearDryer az alapértelmezettet törli, a legkisebb id-jű maradék lép elő; utolsónál üres", () => {
    addDryer({ name: "Alpha" });
    const b = addDryer({ name: "Beta" });
    clearDryer();
    expect(listDryers().map((d) => [d.id, d.isDefault])).toEqual([[b.id, true]]);
    clearDryer();
    expect(listDryers()).toEqual([]);
    expect(getEquipment().dryer).toBeNull();
  });

  it("saveDryer több szárítónál csak az alapértelmezettet módosítja", () => {
    addDryer({ name: "Alpha" });
    const b = addDryer({ name: "Beta" });
    saveDryer({ name: "Alpha 2", maxC: "70" });
    const rows = listDryers();
    expect(rows[0]).toMatchObject({ name: "Alpha 2", maxC: 70, isDefault: true });
    expect(rows.find((d) => d.id === b.id)).toMatchObject({ name: "Beta", maxC: null, isDefault: false });
  });

  it("ismeretlen id: not_found, és nem ír", () => {
    addDryer({ name: "Alpha" });
    expect(keyOf(() => updateDryer(999999, { maxC: "70" }))).toBe("equipment.error.dryerNotFound");
    expect(keyOf(() => deleteDryer(999999))).toBe("equipment.error.dryerNotFound");
    expect(listDryers()).toHaveLength(1);
  });
});

describe("név-egyediség", () => {
  it("kis- és nagybetű, szóköz nem számít: addDryer, updateDryer, saveDryer is ütközik", () => {
    const a = addDryer({ name: "Alpha" });
    const b = addDryer({ name: "Beta" });
    expect(keyOf(() => addDryer({ name: "  ALPHA " }))).toBe("equipment.error.dryerNameTaken");
    expect(keyOf(() => updateDryer(b.id, { name: "alpha" }))).toBe("equipment.error.dryerNameTaken");
    expect(keyOf(() => saveDryer({ name: "beta" }))).toBe("equipment.error.dryerNameTaken");
    expect(listDryers().map((d) => d.name)).toEqual(["Alpha", "Beta"]);
    expect(a.id).toBeLessThan(b.id);
  });

  it("a saját név újramentése átmegy", () => {
    const a = addDryer({ name: "Alpha" });
    expect(updateDryer(a.id, { name: "Alpha", maxC: "70" })).toMatchObject({ name: "Alpha", maxC: 70 });
    expect(saveDryer({ name: "alpha", maxC: "71" })).toMatchObject({ name: "alpha", maxC: 71 });
  });

  it("a név nélküli régi sor nem ütközik", () => {
    getDb().insert(schema.dryerProfiles).values({ active: true, name: null, minC: 40 }).run();
    expect(() => addDryer({ name: "Alpha" })).not.toThrow();
    expect(listDryers().map((d) => d.name)).toEqual([null, "Alpha"]);
  });
});
