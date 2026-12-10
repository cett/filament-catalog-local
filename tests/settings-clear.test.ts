import { beforeEach, describe, expect, it } from "vitest";
import { getSqlite } from "@/db/client";
import { clearSetting, getSetting, setSetting } from "@/server/settings";

// clearSetting removes one key; a missing key is a no-op (no throw), and the other keys stay.

beforeEach(() => {
  getSqlite().prepare("delete from settings where key like 'test_clear_%'").run();
});

describe("clearSetting", () => {
  it("removes the stored value so the read gives null", () => {
    setSetting("test_clear_a", "1");
    clearSetting("test_clear_a");
    expect(getSetting("test_clear_a")).toBeNull();
  });

  it("does nothing for a missing key", () => {
    expect(() => clearSetting("test_clear_missing")).not.toThrow();
    expect(getSetting("test_clear_missing")).toBeNull();
  });

  it("removes only the named key", () => {
    setSetting("test_clear_a", "1");
    setSetting("test_clear_b", "2");
    clearSetting("test_clear_a");
    expect(getSetting("test_clear_a")).toBeNull();
    expect(getSetting("test_clear_b")).toBe("2");
  });
});
