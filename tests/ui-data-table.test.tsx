// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DataTable } from "@/components/data-table";

// DataTable on its own, against literal markup. The call sites that adopt it are pinned in ui-r4-pins.test.tsx.

afterEach(() => cleanup());

const html = (node: React.ReactElement): string => render(node).container.innerHTML;

describe("DataTable", () => {
  it("is a scroll wrapper around a tbl table that holds the caller's head and body", () => {
    expect(
      html(
        <DataTable>
          <thead>
            <tr>
              <th>A</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>1</td>
            </tr>
          </tbody>
        </DataTable>,
      ),
    ).toBe(
      '<div class="overflow-x-auto"><table class="tbl"><thead><tr><th>A</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table></div>',
    );
  });

  it("className is the whole class of the wrapper, not an addition to the default", () => {
    expect(
      html(
        <DataTable className="card overflow-x-auto !p-0">
          <tbody />
        </DataTable>,
      ),
    ).toBe('<div class="card overflow-x-auto !p-0"><table class="tbl"><tbody></tbody></table></div>');
  });

  it("tableClassName follows the fixed tbl class", () => {
    expect(
      html(
        <DataTable tableClassName="min-w-[1100px]">
          <tbody />
        </DataTable>,
      ),
    ).toBe('<div class="overflow-x-auto"><table class="tbl min-w-[1100px]"><tbody></tbody></table></div>');
  });

  it("an empty tableClassName leaves the table class as tbl, with no trailing space", () => {
    expect(
      html(
        <DataTable tableClassName="">
          <tbody />
        </DataTable>,
      ),
    ).toBe('<div class="overflow-x-auto"><table class="tbl"><tbody></tbody></table></div>');
  });
});
