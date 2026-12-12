import type { ReactNode } from "react";

// The empty state of a list or a form: a dashed box with a title and an optional line or action under it. Its own file, not ui.tsx:
// client components import it, and ui.tsx imports the server-side translator.
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-line-strong px-6 py-10 text-center">
      <p className="font-medium">{title}</p>
      {children && <div className="mt-1.5 text-sm text-muted">{children}</div>}
    </div>
  );
}
