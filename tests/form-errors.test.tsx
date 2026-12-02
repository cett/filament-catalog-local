// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FormErrors } from "@/components/form-errors";

// FormErrors in isolation, against literal markup. The three real call sites are pinned separately in
// form-errors-markup.test.tsx (taken from the components before this one existed); these cells pin the component itself.

const BOX = '<div role="alert" class="rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger">';

function html(node: React.ReactElement): string {
  return render(node).container.innerHTML;
}

describe("FormErrors", () => {
  it("renders nothing at all for an empty list, with or without a title", () => {
    expect(html(<FormErrors errors={[]} />)).toBe("");
    expect(html(<FormErrors errors={[]} title="Could not save:" />)).toBe("");
  });

  it("with a title: the heading, then the list with the mt-1 margin", () => {
    expect(html(<FormErrors errors={["One", "Two"]} title="Could not save:" />)).toBe(
      `${BOX}<p class="font-medium">Could not save:</p><ul class="mt-1 list-inside list-disc"><li>One</li><li>Two</li></ul></div>`,
    );
  });

  it("without a title: the bare list, no heading and no mt-1", () => {
    expect(html(<FormErrors errors={["One", "Two"]} />)).toBe(
      `${BOX}<ul class="list-inside list-disc"><li>One</li><li>Two</li></ul></div>`,
    );
  });

  it("an empty-string title is still a title (the old blocks rendered whatever the translator returned)", () => {
    expect(html(<FormErrors errors={["One"]} title="" />)).toBe(
      `${BOX}<p class="font-medium"></p><ul class="mt-1 list-inside list-disc"><li>One</li></ul></div>`,
    );
  });

  it("a single error is one item, and the message text is escaped, not interpreted", () => {
    expect(html(<FormErrors errors={["a <b> & c"]} />)).toBe(
      `${BOX}<ul class="list-inside list-disc"><li>a &lt;b&gt; &amp; c</li></ul></div>`,
    );
  });

  it("is a single role=alert element", () => {
    const { container } = render(<FormErrors errors={["One"]} title="T" />);
    expect(container.querySelectorAll('[role="alert"]')).toHaveLength(1);
    expect(container.children).toHaveLength(1);
  });
});
