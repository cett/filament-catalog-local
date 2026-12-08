import { splitList } from "@/lib/profile-values";

/**
 * A row of small colour squares, one per colour of a stored hex list. Presentational only (no hooks, no i18n): the caller
 * passes the accessible label, so it works in the server datasheet and in the client form alike. Colours that are not a
 * plain #RRGGBB are skipped, so a half-typed value in the form never injects anything into a style attribute.
 */
export function SwatchRow({ hexes, label }: { hexes: string | null | undefined; label: string }) {
  const colours = splitList(hexes).filter((h) => /^#[0-9a-fA-F]{6}$/.test(h));
  if (colours.length === 0) return null;
  return (
    <span className="inline-flex items-center gap-1 align-middle" role="img" aria-label={label}>
      {colours.map((h, i) => (
        <span key={`${h}-${i}`} className="inline-block h-4 w-4 rounded border border-line-strong" style={{ background: h }} title={h} />
      ))}
    </span>
  );
}
