import type { ReactNode } from "react";

// A collapsible card: `<details class="card !p-0">` with the heading row (a chevron and a title on the left, a small
// meta text on the right) and the body under a divider. Native `<details>`: it works without JS, and `open` is the
// caller's (the server and the client render the same state).
//
// The body's class has a FIXED middle (`border-t border-line px-5 py-5`: the divider and the padding of the card) and
// the caller's classes on both sides of it (`bodyClassName` before, `bodyClassNameAfter` for the responsive classes
// that follow): the class attribute stays byte for byte what the call sites wrote.
//
// Documented exception (it stays hand-built): the tuttirial-view disclosure has another summary (one line, a text
// next to the chevron, `text-sm`, no meta) and another body (a padding of its own, no `px-5 py-5`).

interface DisclosureProps {
  /** The heading text, next to the chevron. */
  title: ReactNode;
  /** The small text on the right of the heading row (a count, "2 / 7 filled"). */
  meta: ReactNode;
  open?: boolean;
  /** Classes of the body div before the fixed `border-t border-line px-5 py-5`. */
  bodyClassName?: string;
  /** Classes of the body div after the fixed part. */
  bodyClassNameAfter?: string;
  children: ReactNode;
}

const BODY_FIXED = "border-t border-line px-5 py-5";

export function Disclosure({ title, meta, open, bodyClassName, bodyClassNameAfter, children }: DisclosureProps) {
  const bodyClass = [bodyClassName, BODY_FIXED, bodyClassNameAfter].filter((c) => c).join(" ");
  return (
    <details className="card !p-0" open={open}>
      <summary className="flex items-center justify-between gap-3 px-5 py-4">
        <span className="flex items-center gap-2 text-base font-semibold tracking-tight">
          <span className="chev text-faint">▸</span>
          {title}
        </span>
        <span className="text-xs text-faint">{meta}</span>
      </summary>
      <div className={bodyClass}>{children}</div>
    </details>
  );
}
