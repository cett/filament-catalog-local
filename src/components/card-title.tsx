import type { ReactNode } from "react";

// The title of a card. Its own file, not ui.tsx: the client forms import it, and ui.tsx imports the server-side translator.
// `lg` is the size the settings and equipment cards have always had (the default); `base` is the size of the Section cards.
export type CardTitleSize = "base" | "lg";

const SIZE_CLASS: Record<CardTitleSize, string> = {
  base: "text-base",
  lg: "text-lg",
};

export function CardTitle({ children, id, size = "lg" }: { children: ReactNode; id?: string; size?: CardTitleSize }) {
  return (
    <h2 id={id} className={`${SIZE_CLASS[size]} font-semibold tracking-tight`}>
      {children}
    </h2>
  );
}
