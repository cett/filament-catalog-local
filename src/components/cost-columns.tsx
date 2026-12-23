// A column chart of stacked segments, drawn as plain SVG (no library, no client code). The page always shows the same numbers
// in a table below it: the chart is not the only carrier of a value. A column with no segments is an empty month.

export interface CostColumn {
  /** the short label under the column (the month name) */
  label: string;
  /** the year, under the label, where the chart needs it: the first column and each January; empty otherwise */
  year?: string;
  /** the full label, for the hover text and the accessible title */
  title: string;
  total: number;
  /** the value as the hover text shows it: a dash when the month is unknown, not zero */
  valueText: string;
  segments: { key: string; name: string; value: number; color: string }[];
}

const COLUMN = 26;
const GAP = 14;
const TOP = 10;
const BOTTOM = 38;
const HEIGHT = 192;

export function CostColumns({ columns, ariaLabel }: { columns: CostColumn[]; ariaLabel: string }) {
  const max = Math.max(1, ...columns.map((c) => c.total));
  const width = Math.max(320, columns.length * (COLUMN + GAP) + GAP);
  const plot = HEIGHT - TOP - BOTTOM;
  return (
    <div className="overflow-x-auto">
      <svg
        viewBox={`0 0 ${width} ${HEIGHT}`}
        width={width}
        height={HEIGHT}
        role="img"
        aria-label={ariaLabel}
        className="block max-w-none text-muted"
      >
        <line x1="0" x2={width} y1={HEIGHT - BOTTOM} y2={HEIGHT - BOTTOM} stroke="currentColor" strokeOpacity="0.25" />
        {columns.map((c, i) => {
          const x = GAP + i * (COLUMN + GAP);
          let y = HEIGHT - BOTTOM;
          return (
            <g key={c.label + i}>
              <title>{`${c.title}: ${c.valueText}`}</title>
              {c.segments.map((s) => {
                const h = (s.value / max) * plot;
                y -= h;
                return h > 0 ? <rect key={s.key} x={x} y={y} width={COLUMN} height={h} rx="2" fill={s.color} /> : null;
              })}
              <text x={x + COLUMN / 2} y={HEIGHT - 20} textAnchor="middle" fontSize="10" fill="currentColor">
                {c.label}
              </text>
              {c.year ? (
                <text x={x + COLUMN / 2} y={HEIGHT - 6} textAnchor="middle" fontSize="10" fill="currentColor">
                  {c.year}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
