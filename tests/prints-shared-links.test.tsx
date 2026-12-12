import { describe, expect, it, vi } from "vitest";
import { Pagination } from "@/components/pagination";
import { SpoolCodeLink } from "@/components/ui";
import { renderPage } from "./render-page";

// The two shared pieces of the print pages: the pager and the spool-code link. The markup is pinned to what the pages
// rendered before the extraction, so the list and the detail page show the same link and the same pager.
vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }));

const labels = { nav: "Pages", prev: "Previous", next: "Next", status: "Page 2 of 3" };
const href = (p: number) => `/prints?page=${p}`;

describe("Pagination", () => {
  it("on a middle page: previous and next links to the neighbour pages, and the status between them", async () => {
    const html = await renderPage(<Pagination page={2} pages={3} href={href} labels={labels} />);
    expect(html).toBe(
      '<nav class="mt-4 flex items-center justify-between text-sm" aria-label="Pages">' +
        '<a href="/prints?page=1">Previous</a>' +
        '<span class="text-muted">Page 2 of 3</span>' +
        '<a href="/prints?page=3">Next</a>' +
        "</nav>",
    );
  });

  it("on the first page: no previous link, a placeholder in its place", async () => {
    const html = await renderPage(<Pagination page={1} pages={3} href={href} labels={labels} />);
    expect(html).not.toContain("Previous");
    expect(html).toContain('<a href="/prints?page=2">Next</a>');
  });

  it("on the last page: no next link", async () => {
    const html = await renderPage(<Pagination page={3} pages={3} href={href} labels={labels} />);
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
