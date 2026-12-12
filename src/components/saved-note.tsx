import type { ReactNode } from "react";

// The green "saved" box of the settings and equipment forms: one look and one role (status) for every form that confirms a save.
// Shown only after a successful save; the caller passes the text already translated.
export function SavedNote({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="rounded-xl border border-ok/35 bg-ok/10 px-4 py-3 text-sm text-ok">
      {children}
    </p>
  );
}
