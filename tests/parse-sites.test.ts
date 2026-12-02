import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { deleteSpoolAction } from "@/app/actions";
import { savePrinterAction } from "@/app/equipment-actions";
import { getDb, schema } from "@/db/client";
import { addSpec, createProfile, profileInputSchema } from "@/server/profiles";
import { profile } from "./helpers";

// The places that read what a person typed, checked through their own entry points: the decimal comma and the empty field
// behave the same wherever they are read (src/lib/parse.ts is the one implementation, tests/parse.test.ts pins it).

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));

const form = (values: Record<string, string>): FormData => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.append(k, v);
  return fd;
};
async function redirectOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    const m = /^REDIRECT:(.*)$/.exec((e as Error).message);
    if (m) return m[1]!;
    throw e;
  }
  throw new Error("expected a redirect");
}

describe("the profile form values: a number may be typed with the decimal comma", () => {
  const base = { manufacturer: "Maker", productName: "Product", materialFamily: "PLA" };

  it("a number field takes 1,75 as 1.75, and a text that is no number is an error", () => {
    const ok = profileInputSchema.safeParse({ ...base, diameterMm: "1,75" });
    expect(ok.success).toBe(true);
    expect(ok.success && ok.data.diameterMm).toBe(1.75);
    expect(profileInputSchema.safeParse({ ...base, diameterMm: "abc" }).success).toBe(false);
  });

  it("an empty number field is no value, not 0", () => {
    const r = profileInputSchema.safeParse({ ...base, diameterMm: "" });
    expect(r.success && r.data.diameterMm).toBeNull();
  });
});

describe("a technical specification value is stored as a number when it reads as one", () => {
  const specRow = (profileId: number, value: string | number) => {
    addSpec(getDb(), profileId, { key: "k", label: "Label", value });
    return getDb().select().from(schema.technicalSpecs).where(eq(schema.technicalSpecs.profileId, profileId)).get()!;
  };

  it("12,5 is the number 12.5, the same as 12.5", () => {
    const row = specRow(createProfile(profile({ sku: "SPEC-1" })), "12,5");
    expect([row.valueNum, row.valueText]).toEqual([12.5, null]);
  });

  it("a text stays a text, and a blank value is a text too, not 0", () => {
    const a = specRow(createProfile(profile({ sku: "SPEC-2" })), "see datasheet");
    expect([a.valueNum, a.valueText]).toEqual([null, "see datasheet"]);
    const b = specRow(createProfile(profile({ sku: "SPEC-3" })), "  ");
    expect([b.valueNum, b.valueText]).toEqual([null, "  "]);
  });
});

describe("the id of a server action must be a positive whole number", () => {
  it.each(["0", "-1", "1.5", "abc", ""])("a spool id of %j is refused with an error message and nothing is deleted", async (spoolId) => {
    const pid = createProfile(profile({ sku: "ID-1" }));
    const url = await redirectOf(deleteSpoolAction(form({ profileId: String(pid), spoolId })));
    expect(url).toMatch(/[?&]err=/);
    expect(url).not.toMatch(/[?&]ok=/);
  });
});

describe("the equipment forms read a field that was not posted as the empty text", () => {
  it("every field of the returned values is a string, also when the form had nothing in it", async () => {
    // an invalid value (the nozzle limit is far too high) so that the form comes back with what was posted
    const r = await savePrinterAction({ ok: false, errors: [] }, form({ maxNozzleC: "9999" }));
    expect(r.ok).toBe(false);
    expect(r.values).toBeDefined();
    expect(r.values!.maxNozzleC).toBe("9999");
    for (const [key, value] of Object.entries(r.values!)) expect(typeof value, key).toBe("string");
  });
});
