"use client";

import Form from "next/form";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

/**
 * GET szűrőűrlap: választásnál azonnal, gépelésnél rövid késleltetéssel frissít (kliensoldali navigáció, a fókusz megmarad).
 *
 * The form's own submit keeps it mounted: its fields already show what the user chose, and a remount would take the focus and
 * the text being typed. Any other change of the URL (a row link, Clear filters, the back button) gives the form a new key, so
 * every field is drawn again from the new URL. A field's defaultValue is applied only when the field mounts; without the remount
 * the form would keep the value it was first drawn with, and the next change would submit that value.
 *
 * `drawn` is the query string the server drew the fields from (queryOf of the page's searchParams). It must change in the same
 * render as the fields: the URL alone (useSearchParams) changes before the server's new fields arrive on a back or forward
 * step, and a field mounted in between keeps the old defaultValue.
 */
export function FilterForm({
  action,
  children,
  className,
  drawn,
}: {
  action: string;
  children: ReactNode;
  className?: string;
  drawn: string;
}) {
  const ref = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // the query strings this form submitted (and that differ from the URL at the time) and that the URL has not reached yet
  const pending = useRef<string[]>([]);
  const lastSearch = useRef<string | null>(null);
  const [epoch, setEpoch] = useState(0);

  useLayoutEffect(() => {
    const seen = lastSearch.current;
    lastSearch.current = drawn;
    if (seen === null || seen === drawn) return;
    const at = pending.current.indexOf(drawn);
    if (at >= 0) {
      // the form's own submit: keep the form, and drop this entry and the older ones
      pending.current = pending.current.slice(at + 1);
      return;
    }
    // any other change of the URL: forget the pending submits and the debounce, and draw the form again
    pending.current = [];
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setEpoch((n) => n + 1);
  }, [drawn]);

  const submit = (delay: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => ref.current?.requestSubmit(), delay);
  };
  return (
    <Form
      key={epoch}
      ref={ref}
      action={action}
      className={className}
      onSubmit={() => {
        const form = ref.current;
        if (!form) return;
        const next = new URLSearchParams(new FormData(form) as unknown as string[][]).toString();
        if (next !== drawn) pending.current.push(next);
      }}
      onChange={(e) => {
        const t = e.target as unknown as HTMLInputElement;
        if (t.dataset.noauto !== undefined) return;
        submit(t.tagName === "SELECT" || ["checkbox", "radio", "date"].includes(t.type) ? 0 : 380);
      }}
    >
      {children}
    </Form>
  );
}
