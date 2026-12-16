import { describe, expect, it, vi } from "vitest";
import { Pagination } from "@/components/pagination";
import { SpoolCodeLink } from "@/components/ui";
import { makeT } from "@/i18n/core";
import { makeFormat } from "@/lib/format";
import { parsePaging } from "@/lib/paging";
import { renderPage } from "./render-page";

const T = makeT("en");
const F = makeFormat("en", { currency: "HUF", uniform: true });

// The two shared pieces of the print pages: the pager and the spool-code link. The markup is pinned to what the pages
// rendered before the extraction, so the list and the detail page show the same link and the same pager.
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));

const href = (over: { page?: number; size?: number }) => `/prints?page=${over.page ?? 1}`;
const paging = (page: number) => parsePaging({ page: String(page), size: "25" }, 75);

describe("Pagination", () => {
  it("on a middle page: previous and next links to the neighbour pages, and the status between them", async () => {
    const html = await renderPage(<Pagination paging={paging(2)} href={href} t={T} f={F} />);
    expect(html).toContain('<a href="/prints?page=1">Previous</a>');
    expect(html).toContain('<span class="text-muted">Page 2 of 3</span>');
    expect(html).toContain('<a href="/prints?page=3">Next</a>');
  });

  it("on the first page: no previous link, a placeholder in its place", async () => {
    const html = await renderPage(<Pagination paging={paging(1)} href={href} t={T} f={F} />);
    expect(html).not.toContain("Previous");
    expect(html).toContain('<a href="/prints?page=2">Next</a>');
  });

  it("on the last page: no next link", async () => {
    const html = await renderPage(<Pagination paging={paging(3)} href={href} t={T} f={F} />);
    expect(html).toContain('<a href="/prints?page=2">Previous</a>');
    expect(html).not.toContain("Next");
  });
});

describe("SpoolCodeLink", () => {
  it("links the code to its row in the stock section of its profile, with the mono class", async () => {
    const html = await renderPage(<SpoolCodeLink profileId={12} spoolId={34} code="PLA-0042" />);
    expect(html).toBe('<a href="/filaments/12#keszlet-34" class="mono hover:text-accent-soft">PLA-0042</a>');
  });
});
