import { describe, expect, it, vi } from "vitest";
import { dryAtPlaceAction } from "@/app/equipment-actions";
import { getDb, schema as S } from "@/db/client";
import { tFor } from "@/i18n/core";
import { todayIso } from "@/lib/format";
import { addDryer } from "@/server/equipment";
import { createLocation } from "@/server/locations";
import { createProfile } from "@/server/profiles";
import { eq } from "drizzle-orm";
import { newSpool } from "./capabilities-helpers";
import { profile } from "./helpers";

// What the save of the drying section answers with: what was recorded, spelled out.

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
// no request here, so an empty cookie store: the answer is in the default language (hu)
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));

describe("the save of a drying from a place", () => {
  it("names the day, the spools, the two values and the dryer", async () => {
    const dryer = addDryer({ name: "DEMO Dryer", maxC: 70 }).id;
    const place = createLocation({ name: "Unit", kind: "other", dryerProfileId: dryer }).id;
    const made = newSpool({ status: "open" }, createProfile(profile()));
    getDb().update(S.spools).set({ locationId: place }).where(eq(S.spools.id, made.id)).run();

    const fd = new FormData();
    for (const [k, v] of Object.entries({ placeId: String(place), code: made.code, dryTempC: " 55 ", dryHours: "6", at: todayIso() }))
      fd.append(k, v);
    const r = await dryAtPlaceAction({ errors: [] }, fd);

    const values = { date: todayIso(), count: 1, temp: "55", hours: "6", dryer: "DEMO Dryer" };
    expect(r).toEqual({ errors: [], done: tFor("hu")("dryFrom.done", values) });
    for (const part of [values.date, "55 °C", "6 óra", values.dryer]) expect(r.done).toContain(part);
  });
});
