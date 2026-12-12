import type { ReactNode } from "react";

// The title of a settings or equipment card. Its own file, not ui.tsx: the client forms import it, and ui.tsx imports the server-side
// translator. `lg` is the size the settings and equipment cards have always had, so the markup is the same as before.
export function CardTitle({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <h2 id={id} className="text-lg font-semibold tracking-tight">
      {children}
    </h2>
  );
}
