import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Pagination } from "@/components/pagination";
import { makeT } from "@/i18n/core";
import { makeFormat } from "@/lib/format";
import { parsePaging, setPaging } from "@/lib/paging";

const T = makeT("en");
const F = makeFormat("en", { currency: "HUF", uniform: true });

function bar(total: number, sp: { page?: string; size?: string } = {}, foreign = "") {
  const paging = parsePaging(sp, total);
  const href = (over: { page?: number; size?: number }) => {
    const p = new URLSearchParams(foreign);
    setPaging(p, { page: over.page ?? 1, size: over.size ?? paging.size });
    const s = p.toString();
    return s ? `/list?${s}` : "/list";
  };
  return renderToStaticMarkup(<Pagination paging={paging} href={href} t={T} f={F} />);
}

describe("the paging bar", () => {
  it("is not shown for ten rows or fewer", () => {
    expect(bar(5)).toBe("");
    expect(bar(10)).toBe("");
  });

  it("shows the size switch and no previous or next link when there is one page of more than ten rows", () => {
    const html = bar(11);
    expect(html).toContain("Rows per page");
    expect(html).toContain('href="/list?size=10"');
    expect(html).not.toContain("Next");
    expect(html).not.toContain("Previous");
  });

  it("marks the active size, shows the range and links the neighbouring pages", () => {
    const html = bar(60, { page: "2", size: "25" });
    expect(html).toContain('aria-current="true"');
    expect(html.match(/aria-current/g)).toHaveLength(1);
    expect(html).toContain("26-50 / 60");
    expect(html).toContain("Page 2 of 3");
    expect(html).toContain("Next");
    expect(html).toContain("Previous");
    expect(html).toContain('href="/list?page=3"');
  });

  it("sends every size link to the first page, however far in the list you are", () => {
    // Page 3 of 10 rows each: switching to another size must not carry the page along, or the rows jump
    // (page 3 at 10 rows shows 21-30, page 3 at 25 rows would show 51-75).
    const html = bar(100, { page: "3", size: "10" }, "q=a");
    const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
    const sizeLinks = hrefs.filter((h) => !h.includes("page="));
    expect(sizeLinks).toEqual(["/list?q=a&amp;size=10", "/list?q=a", "/list?q=a&amp;size=50"]);
    // The previous and next links are the only ones that carry a page number, and they carry the right one.
    expect(hrefs.filter((h) => h.includes("page="))).toEqual(["/list?q=a&amp;size=10&amp;page=2", "/list?q=a&amp;size=10&amp;page=4"]);
  });

  it("keeps the other query values of the page on every link", () => {
    const html = bar(60, {}, "q=a&sort=name");
    expect(html).toContain("q=a&amp;sort=name&amp;page=2");
    expect(html).toContain("q=a&amp;sort=name&amp;size=50");
  });
});
