import { describe, expect, it } from "vitest";
import { selectionKeyOf } from "@/lib/selection-key";

// The key of a spool list's selection: the ticks start over whenever the list on the screen changes (a page, a filter, a place,
// a message back from an action), and stay while the list is the same.

describe("the selection key of a spool list", () => {
  it("is the same for the same list, whatever the order of its parameters, and ignores an absent one", () => {
    expect(selectionKeyOf({ page: "2", q: "pla" })).toBe(selectionKeyOf({ q: "pla", page: "2" }));
    expect(selectionKeyOf({ page: "1", ok: undefined })).toBe(selectionKeyOf({ page: "1" }));
  });

  it("changes on a page turn, a place, a filter and a message", () => {
    const base = selectionKeyOf({ id: "3", page: "1" });
    expect(selectionKeyOf({ id: "3", page: "2" })).not.toBe(base);
    expect(selectionKeyOf({ id: "4", page: "1" })).not.toBe(base);
    expect(selectionKeyOf({ id: "3", page: "1", q: "pla" })).not.toBe(base);
    expect(selectionKeyOf({ id: "3", page: "1", ok: "Moved 2 spools." })).not.toBe(base);
  });

  it("keeps a repeated list's key when the values are arrays", () => {
    expect(selectionKeyOf({ f: ["a", "b"] })).toBe(selectionKeyOf({ f: ["a", "b"] }));
    expect(selectionKeyOf({ f: ["a", "b"] })).not.toBe(selectionKeyOf({ f: ["b", "a"] }));
  });
});
