"use client";

import { useState, type ReactNode } from "react";

// The history list of one spool card: its moves and its events in one list, with a filter that only chooses which rows show. The rows
// (and the event controls in them) are built on the server; this component holds nothing but the choice of the filter.

export type HistoryFilter = "all" | "move" | "event";

export interface HistoryRow {
  kind: "move" | "event";
  key: string;
  node: ReactNode;
}

export function SpoolHistoryList({
  rows,
  labels,
}: {
  rows: readonly HistoryRow[];
  labels: { show: string; all: string; move: string; event: string; empty: string };
}) {
  const [filter, setFilter] = useState<HistoryFilter>("all");
  const shown = rows.filter((r) => filter === "all" || r.kind === filter);
  const options: [HistoryFilter, string][] = [
    ["all", labels.all],
    ["move", labels.move],
    ["event", labels.event],
  ];
  return (
    <>
      <div role="group" aria-label={labels.show} className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
        <span className="text-faint">{labels.show}:</span>
        {options.map(([value, text]) => (
          <button
            key={value}
            type="button"
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
            className={`chip ${filter === value ? "chip-on" : ""}`}
          >
            {text}
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className="mt-2 text-xs text-faint">{labels.empty}</p>
      ) : (
        <ol className="mt-3 space-y-1 border-l border-line pl-3 text-xs">
          {shown.map((r) => (
            <li key={r.key} data-kind={r.kind} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted">
              {r.node}
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
