// Reference slice: see docs/reference-slice.md

import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDb, schema } from "@/db/client";
import { deleteDryerAction } from "@/app/equipment-actions";
import { addDryer, listDryers } from "@/server/equipment";

const revalidated = vi.hoisted(() => vi.fn());
vi.mock("next/cache", () => ({ revalidatePath: revalidated }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));

const formWith = (id: number | string) => {
  const fd = new FormData();
  fd.set("id", String(id));
  return fd;
};

beforeEach(() => {
  getDb().delete(schema.dryerProfiles).run();
  revalidated.mockClear();
});

describe("deleting a dryer from the list", () => {
  it("removes the dryer and revalidates the page", async () => {
    const a = addDryer({ name: "Alpha" });
    addDryer({ name: "Beta" });
    await deleteDryerAction(formWith(a.id));
    expect(listDryers().map((d) => d.name)).toEqual(["Beta"]);
    expect(revalidated).toHaveBeenCalledWith("/", "layout");
  });

  it("a dryer that is already gone (a second tab, a double click) is not an error: the page is revalidated and nothing else changes", async () => {
    const a = addDryer({ name: "Alpha" });
    addDryer({ name: "Beta" });
    await deleteDryerAction(formWith(a.id));
    revalidated.mockClear();
    await expect(deleteDryerAction(formWith(a.id))).resolves.toBeUndefined();
    expect(revalidated).toHaveBeenCalledWith("/", "layout");
    expect(listDryers().map((d) => d.name)).toEqual(["Beta"]);
  });

  it("a field that is not a number finds no dryer: nothing is deleted, the page is revalidated", async () => {
    addDryer({ name: "Alpha" });
    await deleteDryerAction(formWith("not-a-number"));
    expect(listDryers()).toHaveLength(1);
    expect(revalidated).toHaveBeenCalledWith("/", "layout");
  });
});
