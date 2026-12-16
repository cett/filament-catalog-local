import { describe, expect, it } from "vitest";
import { DEFAULT_PAGE_SIZE, parsePaging, setPaging, sliceOf } from "@/lib/paging";

describe("parsePaging", () => {
  it("reads a page and a size, and falls back to page 1 and size 25", () => {
    expect(parsePaging({}, 100)).toMatchObject({ page: 1, size: 25, pages: 4, from: 1, to: 25, total: 100 });
    expect(parsePaging({ page: "3", size: "10" }, 100)).toMatchObject({ page: 3, size: 10, pages: 10, from: 21, to: 30 });
  });

  it("a repeated parameter counts its first value, as the catalogue does: ?page=2&page=3 is page 2, ?size=10&size=50 is 10", () => {
    expect(parsePaging({ page: ["2", "3"], size: ["10", "50"] }, 100)).toMatchObject({ page: 2, size: 10, from: 11, to: 20 });
  });

  it("takes only the three sizes, anything else is 25", () => {
    for (const size of ["7", "50x", "", "1e3", "-10", "2.5"]) {
      expect(parsePaging({ size }, 100).size).toBe(DEFAULT_PAGE_SIZE);
    }
    expect(parsePaging({ size: "10" }, 100).size).toBe(10);
    expect(parsePaging({ size: "50" }, 100).size).toBe(50);
  });

  it("keeps the page inside 1..pages", () => {
    for (const page of ["0", "-3", "abc", "", "2.5", "1e3"]) {
      expect(parsePaging({ page }, 100).page).toBe(1);
    }
    expect(parsePaging({ page: "9999" }, 100).page).toBe(4);
  });

  it("counts an exact multiple of the size as its pages, not one more", () => {
    expect(parsePaging({ size: "25" }, 50).pages).toBe(2);
    expect(parsePaging({ size: "25" }, 51).pages).toBe(3);
  });

  it("has one empty page and no row shown for a total of zero", () => {
    expect(parsePaging({ page: "4" }, 0)).toMatchObject({ page: 1, pages: 1, from: 0, to: 0, total: 0 });
  });

  it("shows the last page with its real end", () => {
    expect(parsePaging({ page: "3", size: "25" }, 60)).toMatchObject({ page: 3, pages: 3, from: 51, to: 60 });
  });
});

describe("sliceOf", () => {
  it("takes exactly the rows of the page, the first and the last included", () => {
    const rows = Array.from({ length: 60 }, (_, i) => i + 1);
    expect(sliceOf(rows, { page: 1, size: 10 })).toEqual(rows.slice(0, 10));
    expect(sliceOf(rows, { page: 3, size: 10 })).toEqual(rows.slice(20, 30));
    expect(sliceOf(rows, { page: 3, size: 25 })).toEqual(rows.slice(50, 60));
  });
});

describe("setPaging", () => {
  it("leaves the defaults out of the address", () => {
    const plain = new URLSearchParams();
    setPaging(plain, { page: 1, size: 25 });
    expect(plain.toString()).toBe("");
    const paged = new URLSearchParams("q=a");
    setPaging(paged, { page: 2, size: 50 });
    expect(paged.toString()).toBe("q=a&size=50&page=2");
  });
});
