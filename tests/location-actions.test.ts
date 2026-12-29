import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createLocationAction, deleteLocationAction, moveLocationAction, renameLocationAction } from "@/app/location-actions";
import { tFor } from "@/i18n/core";
import type { PlaceFormState } from "@/lib/location-rules";
import { listLocations } from "@/server/locations";
import { setSetting } from "@/server/settings";
import { freshDb, place, removeDbs } from "./locations-helpers";

// The server actions of the Locations dialogs: what they write, what they answer and when the pages are revalidated.

const revalidated = vi.hoisted(() => [] as string[]);
vi.mock("next/cache", () => ({ revalidatePath: (...args: string[]) => revalidated.push(args.join(" ")) }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined }) }));

const t = tFor("en");
const EMPTY: PlaceFormState = { errors: [] };

beforeEach(() => {
  freshDb();
  setSetting("language", "en");
  revalidated.length = 0;
});
afterAll(removeDbs);

const form = (entries: Record<string, string | number>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) fd.set(k, String(v));
  return fd;
};
const names = () => listLocations().map((l) => [l.name, l.kind, l.parentId]);

/** A refusal: the translated error and the sent values come back, nothing is revalidated. */
function expectRefused(state: PlaceFormState, message: string) {
  expect(state.done).toBeUndefined();
  expect(state.errors).toEqual([message]);
  expect(revalidated).toEqual([]);
}

describe("createLocationAction", () => {
  it("makes a place on the top level (empty parent) and below another one, and answers with it", async () => {
    const root = await createLocationAction(EMPTY, form({ name: " Room ", kind: "room", parentId: "" }));
    const id = listLocations()[0].id;
    expect(root).toEqual({ errors: [], done: { id, message: t("locations.done.created", { path: "Room" }) } });
    const child = await createLocationAction(EMPTY, form({ name: "Box", kind: "box", parentId: id }));
    expect(child.done?.message).toBe(t("locations.done.created", { path: "Room / Box" }));
    expect(names()).toContainEqual(["Box", "box", id]);
    expect(revalidated).toEqual(["/ layout", "/ layout"]);
  });

  it("refuses a bad name, a slot as parent and a parent that is no id, and writes nothing", async () => {
    const slot = place("Slot", null, "slot");
    expectRefused(
      await createLocationAction(EMPTY, form({ name: "a/b", kind: "room", parentId: "" })),
      t("location.error.name", { max: 60 }),
    );
    expectRefused(await createLocationAction(EMPTY, form({ name: "x", kind: "box", parentId: slot })), t("location.error.underSlot"));
    const bad = await createLocationAction(EMPTY, form({ name: "x", kind: "box", parentId: "zero" }));
    expectRefused(bad, t("error.invalidId"));
    expect(bad.values).toEqual({ name: "x", kind: "box", parentId: "zero" });
    expectRefused(await createLocationAction(EMPTY, form({ name: "x", kind: "castle", parentId: "" })), t("location.error.kind"));
    expect(names()).toEqual([["Slot", "slot", null]]);
  });
});

describe("renameLocationAction", () => {
  it("changes the name and the kind", async () => {
    const id = place("Old", null, "box");
    const state = await renameLocationAction(EMPTY, form({ id, name: "New", kind: "drybox" }));
    expect(state.done).toEqual({ id, message: t("locations.done.renamed", { path: "New" }) });
    expect(names()).toEqual([["New", "drybox", null]]);
  });

  it("refuses a name that is taken and an unknown id", async () => {
    place("Taken");
    const id = place("Old");
    expectRefused(await renameLocationAction(EMPTY, form({ id, name: "taken", kind: "other" })), t("location.error.nameTaken"));
    expectRefused(await renameLocationAction(EMPTY, form({ id: 999, name: "x", kind: "other" })), t("location.error.notFound"));
  });
});

describe("moveLocationAction", () => {
  it("puts a place into another one and back to the top level", async () => {
    const room = place("Room");
    const box = place("Box");
    const moved = await moveLocationAction(EMPTY, form({ id: box, parentId: room }));
    expect(moved.done).toEqual({ id: box, message: t("locations.done.moved", { path: "Room / Box", count: 0 }) });
    const back = await moveLocationAction(EMPTY, form({ id: box, parentId: "" }));
    expect(back.done?.message).toBe(t("locations.done.moved", { path: "Box", count: 0 }));
    expect(listLocations().every((l) => l.parentId === null)).toBe(true);
  });

  it("a form without a chosen target is refused, not read as the top level", async () => {
    const room = place("Room");
    const box = place("Box", room);
    expectRefused(await moveLocationAction(EMPTY, form({ id: box })), t("error.invalidId"));
    expect(listLocations().find((l) => l.id === box)?.parentId).toBe(room);
  });

  it("refuses a loop", async () => {
    const room = place("Room");
    const box = place("Box", room);
    expectRefused(await moveLocationAction(EMPTY, form({ id: room, parentId: box })), t("location.error.cycle"));
  });
});

describe("deleteLocationAction", () => {
  it("deletes an empty place and selects its parent; a top-level one leaves no selection", async () => {
    const room = place("Room");
    const box = place("Box", room);
    expect((await deleteLocationAction(EMPTY, form({ id: box }))).done).toEqual({
      id: room,
      message: t("locations.done.deleted", { path: "Room / Box" }),
    });
    expect((await deleteLocationAction(EMPTY, form({ id: room }))).done?.id).toBeNull();
    expect(listLocations()).toEqual([]);
  });

  it("refuses a place that is not empty and an unknown id", async () => {
    const room = place("Room");
    place("Box", room);
    expectRefused(await deleteLocationAction(EMPTY, form({ id: room })), t("location.error.notEmpty"));
    expectRefused(await deleteLocationAction(EMPTY, form({ id: 999 })), t("location.error.notFound"));
    expect(listLocations()).toHaveLength(2);
  });
});
