import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { tFor } from "@/i18n/core";

// The page reads no request here: the translator is the English one, the way a first-run user with that language sees it.
vi.mock("@/i18n/server", () => ({ getT: async () => ({ t: tFor("en"), locale: "en" }) }));

const { Flash } = await import("@/components/ui");
const { default: CatalogPage } = await import("@/app/catalog/page");

const html = (ok?: string, err?: string) => renderToStaticMarkup(Flash({ ok, err }));

describe("Flash: the message of an action, success or error", () => {
  it("a success message is shown as a status", () => {
    const out = html("Saved");
    expect(out).toContain('role="status"');
    expect(out).toContain("Saved");
  });

  it("an error message is shown as an alert, and wins over a success message", () => {
    const out = html("Saved", "Could not save");
    expect(out).toContain('role="alert"');
    expect(out).toContain("Could not save");
    expect(out).not.toContain("Saved");
  });

  it("an EMPTY error next to a success message shows the success message (an empty ?err= in the address must not hide it)", () => {
    const out = html("Saved", "");
    expect(out).toContain('role="status"');
    expect(out).toContain("Saved");
    expect(out).not.toContain('role="alert"');
  });

  it("a blank error (only spaces) is no error either", () => {
    const out = html("Saved", "   ");
    expect(out).toContain('role="status"');
    expect(out).toContain("Saved");
  });

  it("a blank success message next to a real error shows the error", () => {
    const out = html("", "Could not save");
    expect(out).toContain('role="alert"');
    expect(out).toContain("Could not save");
  });

  it("nothing at all, empty or blank on both sides: nothing is rendered", () => {
    for (const [ok, err] of [
      [undefined, undefined],
      ["", ""],
      ["  ", " "],
      [undefined, ""],
    ] as const) {
      expect(html(ok, err)).toBe("");
    }
  });
});

/** The first element of a rendered tree for which `match` holds (the page is a tree of elements until it is rendered). */
function find(
  node: ReactNode,
  match: (el: ReactElement<Record<string, unknown>>) => boolean,
): ReactElement<Record<string, unknown>> | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const hit = find(child, match);
      if (hit) return hit;
    }
    return null;
  }
  if (!isValidElement<Record<string, unknown>>(node)) return null;
  if (match(node)) return node;
  return find(node.props.children as ReactNode, match);
}

describe("the catalog page hands the message of its address to Flash as it is, and an absent one as nothing", () => {
  const flashOf = async (sp: Record<string, string | string[] | undefined>) => {
    const tree = await CatalogPage({ searchParams: Promise.resolve(sp) });
    const el = find(tree, (e) => e.type === Flash);
    if (!el) throw new Error("the page has no Flash");
    return el;
  };
  const shown = async (sp: Record<string, string | string[] | undefined>) =>
    renderToStaticMarkup(Flash((await flashOf(sp)).props as unknown as never));

  it("?ok=<the translated message> is rendered as a status", async () => {
    const message = tFor("en")("demo.loaded");
    expect(message).not.toBe("demo.loaded"); // a real sentence, not the key
    const out = await shown({ ok: message });
    expect(out).toContain('role="status"');
    expect(out).toContain(message);
  });

  it("?err=<message> is rendered as an alert", async () => {
    const out = await shown({ err: "Something broke" });
    expect(out).toContain('role="alert"');
    expect(out).toContain("Something broke");
  });

  it("an absent message is NOT an empty string: the page passes nothing, so Flash has nothing to show", async () => {
    const props = (await flashOf({})).props;
    expect(props.ok).toBeUndefined();
    expect(props.err).toBeUndefined();
    expect(await shown({})).toBe("");
  });

  it("a repeated parameter takes the first value", async () => {
    const out = await shown({ ok: ["first message", "second message"] });
    expect(out).toContain("first message");
    expect(out).not.toContain("second message");
  });
});
