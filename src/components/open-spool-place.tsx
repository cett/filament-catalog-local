import Link from "next/link";
import type { TFn } from "@/i18n/core";
import { splitLocationPath } from "@/lib/location-path";

// The place line of a spool on the dashboard: the place as one line, the parents shortened, the innermost name always whole.
// A synchronous component on purpose: the spool tile is a server component, and the test renders this part alone.

export interface OpenSpoolPlaceInput {
  location: string | null;
  locationId: number | null;
}

/** slot and bag have their own icon and tag, every other kind of place is a plain place; a text with no id is not in the tree. */
export type PlaceKind = "slot" | "bag" | "place" | "unlinked" | "none";

export function placeKindOf(spool: OpenSpoolPlaceInput, locationKind: string | null): PlaceKind {
  if (spool.locationId !== null) return locationKind === "slot" ? "slot" : locationKind === "vacbag" ? "bag" : "place";
  return spool.location ? "unlinked" : "none";
}

const ICON = {
  slot: "M12 4a8 8 0 100 16 8 8 0 000-16zM12 10a2 2 0 100 4 2 2 0 000-4z",
  bag: "M6 4h12l1 16H5zM6 4l2 3h8l2-3M9 13h6",
  place: "M12 21s7-6.2 7-11a7 7 0 10-14 0c0 4.8 7 11 7 11zM12 8a2 2 0 100 4 2 2 0 000-4z",
  none: "M5 12h14",
} as const;

// The colours are the theme's own classes (the theme defines --color-*, and Tailwind turns each into text-*/border-*). A plain
// var(--name) in a style would read a variable the theme does not define, and the colour would be lost.
const TONE: Record<PlaceKind, string> = {
  slot: "text-info",
  bag: "text-teal",
  place: "text-fg",
  unlinked: "text-warn",
  none: "text-muted",
};

const TAG_TONE: Record<"slot" | "bag" | "unlinked", string> = {
  slot: "border-info text-info",
  bag: "border-teal text-teal",
  unlinked: "border-dashed border-warn text-warn",
};

function Icon({ d }: { d: string }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="shrink-0"
    >
      <path d={d} />
    </svg>
  );
}

export function OpenSpoolPlace({ spool, locationKind, t }: { spool: OpenSpoolPlaceInput; locationKind: string | null; t: TFn }) {
  const kind = placeKindOf(spool, locationKind);
  const tag = "inline-flex shrink-0 items-center rounded-full border px-2 text-[11px] font-medium leading-[18px] whitespace-nowrap";
  if (kind === "none") {
    return (
      <span className={`flex min-w-0 items-center gap-1.5 text-xs italic ${TONE.none}`}>
        <Icon d={ICON.none} />
        <span>{t("dash.open.place.none")}</span>
      </span>
    );
  }
  const path = spool.location ?? "";
  if (kind === "unlinked") {
    return (
      <span className={`flex min-w-0 items-center gap-1.5 text-xs ${TONE.unlinked}`} title={path}>
        <Icon d={ICON.place} />
        <span className="min-w-0 flex-1 break-words">{path}</span>
        <span className={`${tag} ${TAG_TONE.unlinked}`}>{t("dash.open.place.unlinked")}</span>
      </span>
    );
  }
  const { parents, last } = splitLocationPath(path);
  const icon = kind === "slot" ? ICON.slot : kind === "bag" ? ICON.bag : ICON.place;
  // w-max: the link covers its text only, so the room beside it is the spool's own (the tile's overlay link); z-10 keeps the link
  // itself above that overlay. The parents are clipped, never shrunk to nothing: the marker before the innermost name always shows.
  return (
    <Link
      href={`/locations?id=${spool.locationId}`}
      title={path}
      className={`relative z-10 flex w-max min-w-0 max-w-full items-center gap-1.5 text-xs hover:underline ${TONE[kind]}`}
    >
      <Icon d={icon} />
      {parents && <span className="min-w-0 shrink overflow-hidden whitespace-nowrap text-muted">{parents}</span>}
      {parents && (
        <span aria-hidden="true" className="shrink-0 text-muted">
          …
        </span>
      )}
      <span className="min-w-0 max-w-full break-words font-semibold">{last}</span>
      {kind === "slot" && <span className={`${tag} ${TAG_TONE.slot}`}>{t("dash.open.place.tag.slot")}</span>}
      {kind === "bag" && <span className={`${tag} ${TAG_TONE.bag}`}>{t("dash.open.place.tag.bag")}</span>}
    </Link>
  );
}
