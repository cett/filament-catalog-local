// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Disclosure } from "@/components/disclosure";

// Disclosure on its own, against literal markup. The call sites that adopt it are pinned in ui-r4-pins.test.tsx.

afterEach(() => cleanup());

const html = (node: React.ReactElement): string => render(node).container.innerHTML;

const SUMMARY =
  '<summary class="flex items-center justify-between gap-3 px-5 py-4"><span class="flex items-center gap-2 text-base font-semibold tracking-tight"><span class="chev text-faint">▸</span>Title</span><span class="text-xs text-faint">3 rows</span></summary>';

describe("Disclosure", () => {
  it("is a details card with the heading row and the body under the fixed divider and padding", () => {
    expect(
      html(
        <Disclosure title="Title" meta="3 rows">
          <p>body</p>
        </Disclosure>,
      ),
    ).toBe(`<details class="card !p-0">${SUMMARY}<div class="border-t border-line px-5 py-5"><p>body</p></div></details>`);
  });

  it("open sets the open attribute; false and missing do not", () => {
    expect(
      html(
        <Disclosure title="Title" meta="3 rows" open>
          x
        </Disclosure>,
      ),
    ).toContain('<details class="card !p-0" open="">');
    cleanup();
    expect(
      html(
        <Disclosure title="Title" meta="3 rows" open={false}>
          x
        </Disclosure>,
      ),
    ).toContain('<details class="card !p-0">');
  });

  it("the caller's body classes go before and after the fixed part, in that order", () => {
    expect(
      html(
        <Disclosure title="Title" meta="3 rows" bodyClassName="grid gap-4" bodyClassNameAfter="sm:grid-cols-2">
          x
        </Disclosure>,
      ),
    ).toContain('<div class="grid gap-4 border-t border-line px-5 py-5 sm:grid-cols-2">x</div>');
    cleanup();
    expect(
      html(
        <Disclosure title="Title" meta="3 rows" bodyClassName="space-y-3">
          x
        </Disclosure>,
      ),
    ).toContain('<div class="space-y-3 border-t border-line px-5 py-5">x</div>');
    cleanup();
    expect(
      html(
        <Disclosure title="Title" meta="3 rows" bodyClassNameAfter="sm:grid-cols-2">
          x
        </Disclosure>,
      ),
    ).toContain('<div class="border-t border-line px-5 py-5 sm:grid-cols-2">x</div>');
  });

  it("an empty class string adds no stray space", () => {
    expect(
      html(
        <Disclosure title="Title" meta="3 rows" bodyClassName="" bodyClassNameAfter="">
          x
        </Disclosure>,
      ),
    ).toContain('<div class="border-t border-line px-5 py-5">x</div>');
  });

  it("title and meta can be rich content", () => {
    const out = html(
      <Disclosure
        title={
          <>
            Tech <b>data</b>
          </>
        }
        meta={<i>1 row</i>}
      >
        x
      </Disclosure>,
    );
    expect(out).toContain('<span class="chev text-faint">▸</span>Tech <b>data</b></span>');
    expect(out).toContain('<span class="text-xs text-faint"><i>1 row</i></span>');
  });
});
