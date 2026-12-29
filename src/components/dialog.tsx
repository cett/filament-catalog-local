"use client";

import { useEffect, useRef, type ReactNode } from "react";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface DialogProps {
  /** Called on Escape and on a mousedown on the backdrop itself. */
  onClose: () => void;
  /** The `id` of the element that names the dialog (`aria-labelledby`). */
  labelledBy: string;
  /** The `id` of the element that describes it (`aria-describedby`); no attribute when missing. */
  describedBy?: string;
  /** The WHOLE class of the panel. */
  className: string;
  children: ReactNode;
}

/**
 * A modal dialog: a backdrop and a `role="dialog" aria-modal` panel. Render it only while it is open: it takes the
 * focus into the panel when it mounts, keeps Tab and Shift+Tab inside the panel, closes on Escape and on a mousedown on
 * the backdrop, and locks the scroll of the page, restoring the overflow the page had before (not a fixed value) when it
 * unmounts.
 *
 * It does NOT give the focus back: that is the owner's, in its `onClose` (the owner knows its trigger, and a dialog
 * that closes because the owner unmounted it has no trigger to focus).
 *
 * Documented exception (it stays hand-built): the first-run language picker is a no-JavaScript server overlay that must
 * not be dismissible, so it has no Escape, no backdrop close and no trap; see language-picker.tsx.
 */
export function Dialog({ onClose, labelledBy, describedBy, className, children }: DialogProps) {
  const panel = useRef<HTMLDivElement>(null);
  // the latest onClose, so a caller that passes a new function on each render does not re-run the effect below (that would
  // capture the already locked overflow as "the previous one" and move the focus again)
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab" || !panel.current) return;
      // of a radio group with a chosen radio the browser stops on that one only, so the others are no ends of the trap
      const chosen = [...panel.current.querySelectorAll<HTMLInputElement>('input[type="radio"]:checked')].map((r) => r.name);
      const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (el) => !(el instanceof HTMLInputElement && el.type === "radio" && !el.checked && chosen.includes(el.name)),
      );
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const cur = document.activeElement;
      if (!panel.current.contains(cur)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && cur === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && cur === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/60 p-4 backdrop-blur-sm no-print"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={panel} role="dialog" aria-modal="true" aria-labelledby={labelledBy} aria-describedby={describedBy} className={className}>
        {children}
      </div>
    </div>
  );
}
