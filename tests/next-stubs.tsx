// Stand-ins for the next/* modules the pages and components import. Kept free of DOM-only imports so the
// server-rendered page tests (node environment) can use them as well as the jsdom component tests.
import type { AnchorHTMLAttributes } from "react";

/**
 * next/link without the app router: a plain anchor with the same href. Use in a test file as
 * `vi.mock("next/link", async () => ({ default: (await import("./next-stubs")).LinkStub }))`.
 */
export function LinkStub({ href, children, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  return (
    <a href={href} {...rest}>
      {children}
    </a>
  );
}

/** A router stand-in: every navigation method is a no-op that the test can inspect. */
export function routerStub() {
  const calls: string[] = [];
  return {
    calls,
    push: (href: string) => calls.push(`push:${href}`),
    replace: (href: string) => calls.push(`replace:${href}`),
    refresh: () => calls.push("refresh"),
    back: () => calls.push("back"),
    forward: () => calls.push("forward"),
    prefetch: () => undefined,
  };
}
