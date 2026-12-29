import { describe, expect, it } from "vitest";
import { cleanProject, foldKey, groupKeyOf, PROJECT_MAX } from "@/server/stock/print-project";

describe("the project rules", () => {
  it("cleans the edge spaces and reads an empty text as none", () => {
    expect(cleanProject("  Dollhouse  ")).toBe("Dollhouse");
    expect(cleanProject("Doll  house")).toBe("Doll  house");
    for (const empty of ["", "   ", "\t\n", null, undefined]) expect(cleanProject(empty)).toBeNull();
    expect(PROJECT_MAX).toBe(200);
  });

  it("folds case, accents and edge spaces together", () => {
    // ő and ű split into a letter and a combining mark under NFD, like á
    expect(foldKey("  Őrző Fűtés ")).toBe(foldKey("orzo futes"));
    expect(foldKey("ÁRVÍZ")).toBe("arviz");
    expect(foldKey("Doll  house")).not.toBe(foldKey("Doll house"));
  });

  it("keeps different names of other scripts apart", () => {
    expect(foldKey("Ваза")).toBe(foldKey("ваза"));
    expect(foldKey("Ваза")).not.toBe(foldKey("Крышка"));
    expect(foldKey("花瓶")).not.toBe(foldKey("蓋"));
    expect(foldKey("🎁")).not.toBe(foldKey("🎄"));
    expect(foldKey("Ваза")).not.toBe("");
  });

  it("groups by the project, and by the name only without one", () => {
    expect(groupKeyOf({ project: "Dollhouse", name: "Chair" })).toBe(groupKeyOf({ project: " dollhouse ", name: "Table" }));
    expect(groupKeyOf({ project: null, name: "Vase" })).toBe(groupKeyOf({ project: "  ", name: " VASE " }));
    expect(groupKeyOf({ project: null, name: "Vase" })).not.toBe(groupKeyOf({ project: null, name: "Lid" }));
  });

  it("keeps a project and a print name with the same text apart", () => {
    expect(groupKeyOf({ project: "Vase", name: "Chair" })).not.toBe(groupKeyOf({ project: null, name: "Vase" }));
  });

  it("puts the unnamed prints without a project into one group", () => {
    expect(groupKeyOf({ project: null, name: "" })).toBe("n:");
    expect(groupKeyOf({ project: null, name: "   " })).toBe("n:");
    expect(groupKeyOf({ project: "Set", name: "" })).toBe("p:set");
  });
});
