import type { ReactNode } from "react";

// A data table in its scroll wrapper: `<div class="overflow-x-auto"><table class="tbl">` with the caller's `thead` and
// `tbody` as the children.
//
//   - `className` is the WHOLE class of the wrapper div (default `overflow-x-auto`); the card variant passes
//     `card overflow-x-auto !p-0`, so the attribute stays what the site wrote
//   - `tableClassName` follows the fixed `tbl` (`tbl min-w-[1100px]`)
//
// Documented exceptions (they stay hand-built): the empty-state blocks next to the tables (a dashed box with a title and a
// hint), which are not tables.

interface DataTableProps {
  /** The whole class of the scroll wrapper; `overflow-x-auto` when missing. */
  className?: string;
  /** Classes after the fixed `tbl` of the table. */
  tableClassName?: string;
  /** The `thead` and `tbody` of the table. */
  children: ReactNode;
}

export function DataTable({ className = "overflow-x-auto", tableClassName, children }: DataTableProps) {
  return (
    <div className={className}>
      <table className={tableClassName ? `tbl ${tableClassName}` : "tbl"}>{children}</table>
    </div>
  );
}
