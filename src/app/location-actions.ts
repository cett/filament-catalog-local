"use server";

import { revalidatePath } from "next/cache";
import { AppError } from "@/i18n/errors";
import { getT } from "@/i18n/server";
import type { LocationKind } from "@/lib/location-path";
import type { ConvertFormState } from "@/lib/location-convert-form";
import type { PlaceFormState, SlotFormState } from "@/lib/location-rules";
import { runForm, stringEntries } from "@/server/action";
import { formPositiveInt, formString } from "@/server/form-data";
import { applyLocationConvert, convertInput, planLocationConvert } from "@/server/location-convert";
import { createLocation, deleteLocation, listLocations, locationPath, moveLocation, updateLocation } from "@/server/locations";
import { addExternalHolder, changeSlot, undoSlotChange, useUpInSlot } from "@/server/stock/slot-ops";

// The server actions of the Locations page, one per dialog. The rules (names, slots, loops, path length, "only an empty place
// is deleted") are the domain's: a refusal comes back as a translated error in the dialog. On success the action answers with
// the place to select and the message; the dialog closes itself and goes there.
// The actions of the Slots tab answer with the message and, where the operation can be taken back, its token.

/** The parent field: the empty text is the top level, anything else must be an id. */
const parentOf = (fd: FormData): number | null => (formString(fd, "parentId") === "" ? null : formPositiveInt(fd, "parentId"));

async function run<T>(fd: FormData, write: () => T) {
  const r = await runForm(write, stringEntries(fd));
  if (r.failed) return r.failed;
  revalidatePath("/", "layout");
  return { errors: [], done: r.value };
}

/** The dryer field of a place dialog: the empty text is "none"; a dialog without the field (no dryer yet) changes nothing. */
const dryerOf = (fd: FormData): number | null | undefined =>
  !fd.has("dryerId") ? undefined : formString(fd, "dryerId") === "" ? null : formPositiveInt(fd, "dryerId");

/** The field as a place: the empty text is "no place". A form without the field is refused, not read as that. */
const placeOrNone = (fd: FormData, key: string): number | null =>
  fd.has(key) && formString(fd, key) === "" ? null : formPositiveInt(fd, key);

export async function createLocationAction(_prev: PlaceFormState, fd: FormData): Promise<PlaceFormState> {
  const { t } = await getT();
  return run(fd, () => {
    // the kind is checked by the domain, like every other rule
    const made = createLocation({
      name: formString(fd, "name"),
      kind: formString(fd, "kind") as LocationKind,
      parentId: parentOf(fd),
      dryerProfileId: dryerOf(fd),
    });
    return { id: made.id, message: t("locations.done.created", { path: locationPath(made.id) }) };
  });
}

export async function renameLocationAction(_prev: PlaceFormState, fd: FormData): Promise<PlaceFormState> {
  const { t } = await getT();
  return run(fd, () => {
    const id = formPositiveInt(fd, "id");
    updateLocation(id, { name: formString(fd, "name"), kind: formString(fd, "kind") as LocationKind, dryerProfileId: dryerOf(fd) });
    return { id, message: t("locations.done.renamed", { path: locationPath(id) }) };
  });
}

export async function moveLocationAction(_prev: PlaceFormState, fd: FormData): Promise<PlaceFormState> {
  const { t } = await getT();
  return run(fd, () => {
    const id = formPositiveInt(fd, "id");
    // a form with no target chosen has no field at all: that must not read as "to the top level"
    if (!fd.has("parentId")) formPositiveInt(fd, "parentId");
    const { movedSpools } = moveLocation(id, parentOf(fd));
    return { id, message: t("locations.done.moved", { path: locationPath(id), count: movedSpools }) };
  });
}

export async function deleteLocationAction(_prev: PlaceFormState, fd: FormData): Promise<PlaceFormState> {
  const { t } = await getT();
  return run(fd, () => {
    const id = formPositiveInt(fd, "id");
    const parentId = listLocations().find((l) => l.id === id)?.parentId ?? null;
    // read before the delete; an unknown id is refused here as "not found"
    const path = locationPath(id);
    deleteLocation(id);
    return { id: parentId, message: t("locations.done.deleted", { path }) };
  });
}

/** Load, unload or swap a slot: `outCode` names the spool that leaves it, `inCode` the one that comes. */
export async function slotMoveAction(_prev: SlotFormState, fd: FormData): Promise<SlotFormState> {
  const { t } = await getT();
  return run(fd, () => {
    const slotId = formPositiveInt(fd, "slotId");
    const outCode = formString(fd, "outCode");
    const inCode = formString(fd, "inCode");
    // the place list is disabled while a bag is the choice, and a disabled field is not sent: then the bag decides the place.
    // Without a bag choice a missing destination is still refused (the field is read, so it fails loudly).
    const bagDecides = formString(fd, "outBag") === "on" && ["same", "empty"].includes(formString(fd, "outBagMode"));
    const outTo = outCode && !(bagDecides && !fd.has("outTo")) ? placeOrNone(fd, "outTo") : null;
    // the box "into a bag" and its choice: the bag it came from ("same") or an empty bag ("empty") take outBagId, a new bag ("new")
    // is made under the place the spool goes back to
    const boxOn = outCode !== "" && formString(fd, "outBag") === "on";
    const bagChoice = boxOn ? formString(fd, "outBagMode") : "";
    // a box that is on with a choice this code does not know (or none) is refused: it must not unload the spool as if the box were off
    if (boxOn && !["new", "same", "empty"].includes(bagChoice)) throw new AppError("error.invalidId");
    const outBag =
      bagChoice === "new"
        ? ({ mode: "new" } as const)
        : bagChoice === "same"
          ? ({ mode: "existing", bagId: formPositiveInt(fd, "outBagId") } as const)
          : bagChoice === "empty"
            ? ({ mode: "empty", bagId: formPositiveInt(fd, "outBagId") } as const)
            : undefined;
    const { token, opened, outAt } = changeSlot({
      slotId,
      out: outCode ? { code: outCode, toLocationId: outTo, remainingG: formString(fd, "grams"), bag: outBag } : undefined,
      in: inCode
        ? {
            code: inCode,
            // the field is there only for a spool that has no place yet
            homeLocationId: fd.has("home") ? placeOrNone(fd, "home") : null,
            markOpened: formString(fd, "opened") === "on",
          }
        : undefined,
    });
    const parts: string[] = [];
    // the place the spool is in after the change: its bag when it went into one (the place field may be locked then)
    if (outCode) parts.push(t("slots.done.removed", { code: outCode, place: outAt === null ? t("picker.none") : locationPath(outAt) }));
    if (inCode) {
      const loaded = t("slots.done.loaded", { code: inCode, slot: listLocations().find((l) => l.id === slotId)!.name });
      parts.push(opened ? `${loaded}, ${t("slots.done.opened")}` : loaded);
    }
    const text = `${parts.join("; ")}.`;
    return { token, message: outCode && inCode ? t("slots.done.swapped", { text }) : text };
  });
}

export async function slotUsedUpAction(_prev: SlotFormState, fd: FormData): Promise<SlotFormState> {
  const { t } = await getT();
  return run(fd, () => {
    const code = formString(fd, "code");
    const { token } = useUpInSlot(formPositiveInt(fd, "slotId"), code);
    return { token, message: t("slots.done.usedUp", { code }) };
  });
}

export async function slotUndoAction(_prev: SlotFormState, fd: FormData): Promise<SlotFormState> {
  const { t } = await getT();
  return run(fd, () => {
    undoSlotChange(formString(fd, "token"));
    return { message: t("slots.done.undone") };
  });
}

/** The choice of the conversion page travels as one JSON field, checked like any other input. */
const choiceOf = (fd: FormData) => convertInput.parse(JSON.parse(formString(fd, "choice")));

export async function previewLocationConvertAction(_prev: ConvertFormState, fd: FormData): Promise<ConvertFormState> {
  const r = await runForm(() => planLocationConvert(choiceOf(fd)), stringEntries(fd));
  // a refusal may mean the page lists what is gone (converted in another tab): it is read again
  if (r.failed) revalidatePath("/", "layout");
  return r.failed ?? { errors: [], review: { plan: r.value, choice: formString(fd, "choice") } };
}

export async function applyLocationConvertAction(_prev: ConvertFormState, fd: FormData): Promise<ConvertFormState> {
  const r = await runForm(() => applyLocationConvert(choiceOf(fd), formString(fd, "fingerprint")), stringEntries(fd));
  if (r.failed) {
    revalidatePath("/", "layout");
    // the refusal comes with the plan as it is now, when the choice still fits what is stored
    const again = await runForm(() => planLocationConvert(choiceOf(fd)), stringEntries(fd));
    return again.failed ? r.failed : { ...r.failed, review: { plan: again.value, choice: formString(fd, "choice") } };
  }
  revalidatePath("/", "layout");
  return { errors: [], done: r.value.counts };
}

export async function addHolderAction(_prev: SlotFormState, fd: FormData): Promise<SlotFormState> {
  const { t } = await getT();
  return run(fd, () => {
    const { id } = addExternalHolder(formPositiveInt(fd, "printerId"), (n) => t("slots.holderName", { n }));
    return { message: t("locations.done.created", { path: locationPath(id) }) };
  });
}
