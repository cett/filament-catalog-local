import type { LocationKind } from "@/lib/location-path";

const PATHS: Record<LocationKind, string> = {
  room: "M3 11l9-7 9 7M5 10v10h14V10",
  zone: "M4 4h16v16H4zM4 12h16M12 4v16",
  rack: "M5 3v18M19 3v18M5 8h14M5 14h14M5 20h14",
  shelf: "M3 14h18M5 14v5M19 14v5M7 14V8h10v6",
  box: "M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8",
  drybox: "M4 7h16v13H4zM2 7h20M12 10c2 2.5 3 3.8 3 5a3 3 0 01-6 0c0-1.2 1-2.5 3-5z",
  vacbag: "M6 4h12l1 16H5zM6 4l2 3h8l2-3M9 13h6",
  dryer: "M4 5h16v14H4zM8 15c0-2 2-2 2-4M12 15c0-2 2-2 2-4M16 15c0-2 2-2 2-4",
  printer: "M5 21V3h14v18M5 8h14M9 12h6v4H9zM3 21h18",
  ams: "M3 8h18v10H3zM7 13a1.5 1.5 0 103 0 1.5 1.5 0 00-3 0M14 13a1.5 1.5 0 103 0 1.5 1.5 0 00-3 0",
  slot: "M12 4a8 8 0 100 16 8 8 0 000-16zM12 10a2 2 0 100 4 2 2 0 000-4z",
  other: "M12 4a8 8 0 100 16 8 8 0 000-16z",
};

/** The picture of a kind of place. Decoration only: the kind is also written out where it matters. */
export function KindIcon({ kind, className = "h-4 w-4" }: { kind: string; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`shrink-0 ${className}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {/* "none": no place of the tree (nowhere, or a text that names none) */}
      <path d={kind === "none" ? "M5 12h14" : (PATHS[kind as LocationKind] ?? PATHS.other)} />
    </svg>
  );
}
