"use client";

// The drag shell of the place tree. A place dragged onto another row, or onto the top-level band that shows while dragging, opens
// the move window with that target chosen; the drop writes nothing, the window's approval does. Only a fine pointer drags: on touch
// the rows stay plain links and the "Move" button does the same. Anything else dragged in (text, a link, a file) is refused.

import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { MoveFromDrop } from "@/components/locations/place-dialogs";
import { useT } from "@/i18n/client";
import { moveTargets, type PlaceRef } from "@/lib/location-rules";

/** The data type of a dragged place. A drag without it (text, a link, a file) is not accepted. */
const PLACE_TYPE = "application/x-location-place";

export interface TreeDndItem {
  place: PlaceRef;
  /** the spools of the place and of everything below it; the move window shows this total */
  total: number;
}

/** A row or the top-level band under the pointer. `parentId` null is the top level. */
interface Target {
  parentId: number | null;
}

function targetOf(el: EventTarget | null): Target | null {
  const hit = el instanceof Element ? el.closest<HTMLElement>("[data-place-id],[data-drop-root]") : null;
  if (!hit) return null;
  return { parentId: hit.dataset.dropRoot !== undefined ? null : Number(hit.dataset.placeId) };
}

export function TreeDnd({ places, items, children }: { places: PlaceRef[]; items: TreeDndItem[]; children: ReactNode }) {
  const t = useT();
  const shell = useRef<HTMLDivElement>(null);
  const [fine, setFine] = useState(false);
  // the place being dragged, null when nothing is
  const [dragged, setDragged] = useState<number | null>(null);
  const [hover, setHover] = useState<Target | null>(null);
  // the move window of a drop: the place and its new parent
  const [open, setOpen] = useState<{ id: number; parentId: number | null } | null>(null);

  useEffect(() => {
    const query = typeof window.matchMedia === "function" ? window.matchMedia("(pointer: fine)") : null;
    const apply = () => setFine(query?.matches ?? false);
    apply();
    query?.addEventListener("change", apply);
    return () => query?.removeEventListener("change", apply);
  }, []);

  // the same rules as the move window's list: a target the window would grey out takes no drop
  const moved = dragged === null ? undefined : places.find((p) => p.id === dragged);
  const targets = moved ? moveTargets(places, moved.id) : [];
  const verdict = (parentId: number | null) => targets.find((x) => x.id === parentId);
  const accepts = (parentId: number | null) => verdict(parentId)?.block === null;

  // rows are React-rendered on each pass, so the draggable flag and the greyed-out rows are set on each render
  useEffect(() => {
    shell.current?.querySelectorAll<HTMLElement>("[data-place-id]").forEach((row) => {
      row.draggable = fine;
      row.style.opacity = dragged !== null && !accepts(Number(row.dataset.placeId)) ? "0.45" : "";
    });
  });

  const onDragStart = (e: DragEvent<HTMLDivElement>) => {
    const row = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-place-id]") : null;
    if (!row || !fine) return;
    e.dataTransfer.setData(PLACE_TYPE, row.dataset.placeId ?? "");
    e.dataTransfer.effectAllowed = "move";
    setDragged(Number(row.dataset.placeId));
  };

  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (dragged === null || !e.dataTransfer.types.includes(PLACE_TYPE)) return;
    const target = targetOf(e.target);
    setHover((prev) => (prev && target && prev.parentId === target.parentId ? prev : target));
    if (target && accepts(target.parentId)) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
    }
  };

  const onDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHover(null);
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    const target = targetOf(e.target);
    if (dragged === null || !e.dataTransfer.types.includes(PLACE_TYPE) || !target || !accepts(target.parentId)) return;
    e.preventDefault();
    setOpen({ id: dragged, parentId: target.parentId });
    setDragged(null);
    setHover(null);
  };

  const onDragEnd = () => {
    setDragged(null);
    setHover(null);
  };

  const refusal = hover && dragged !== null ? verdict(hover.parentId)?.block : null;
  const openNode = open ? places.find((p) => p.id === open.id) : undefined;
  const openItem = open ? items.find((i) => i.place.id === open.id) : undefined;

  return (
    <div
      ref={shell}
      className="relative min-w-0 space-y-3"
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
    >
      {/* Only on a fine pointer, and out of the flow: the strip is laid over the head of the card (the eyebrow line), so no row
          moves while a place is dragged, and a touch screen gets no empty band. It says the top level, or why the row under the
          pointer cannot take the place. Hidden (invisible: no pointer events) when nothing is dragged. */}
      {fine && (
        <div
          data-drop-root=""
          className={`absolute inset-x-0 top-0 z-10 flex h-9 items-center rounded-lg border border-dashed bg-surface px-3 text-sm ${
            dragged === null
              ? "invisible"
              : !refusal && hover?.parentId === null
                ? "border-accent bg-accent/10"
                : "border-line-strong text-muted"
          }`}
        >
          {refusal ? (
            <span role="status" className="min-w-0 line-clamp-2 text-xs leading-4 text-warn">
              {t("locations.drag.refused", { reason: t(`locations.move.block.${refusal}`) })}
            </span>
          ) : (
            <span className="min-w-0 truncate">{t("locations.move.root")}</span>
          )}
        </div>
      )}
      {children}
      {fine && <p className="text-xs text-faint">{t("locations.drag.help")}</p>}
      {openNode && openItem && open && (
        <MoveFromDrop
          places={places}
          node={openNode}
          spools={{ total: openItem.total, empty: 0, discarded: 0 }}
          target={open.parentId}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}
