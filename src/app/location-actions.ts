"use server";

import { revalidatePath } from "next/cache";
import { getT } from "@/i18n/server";
import type { LocationKind } from "@/lib/location-path";
import type { PlaceFormState } from "@/lib/location-rules";
import { runForm, stringEntries } from "@/server/action";
import { formPositiveInt, formString } from "@/server/form-data";
import { createLocation, deleteLocation, listLocations, locationPath, moveLocation, updateLocation } from "@/server/locations";

// The server actions of the Locations page, one per dialog. The rules (names, slots, loops, path length, "only an empty place
// is deleted") are the domain's: a refusal comes back as a translated error in the dialog. On success the action answers with
// the place to select and the message; the dialog closes itself and goes there.

/** The parent field: the empty text is the top level, anything else must be an id. */
const parentOf = (fd: FormData): number | null => (formString(fd, "parentId") === "" ? null : formPositiveInt(fd, "parentId"));

async function run(fd: FormData, write: () => NonNullable<PlaceFormState["done"]>): Promise<PlaceFormState> {
  const r = await runForm(write, stringEntries(fd));
  if (r.failed) return r.failed;
  revalidatePath("/", "layout");
  return { errors: [], done: r.value };
}

export async function createLocationAction(_prev: PlaceFormState, fd: FormData): Promise<PlaceFormState> {
  const { t } = await getT();
  return run(fd, () => {
    // the kind is checked by the domain, like every other rule
    const made = createLocation({
      name: formString(fd, "name"),
      kind: formString(fd, "kind") as LocationKind,
      parentId: parentOf(fd),
    });
    return { id: made.id, message: t("locations.done.created", { path: locationPath(made.id) }) };
  });
}

export async function renameLocationAction(_prev: PlaceFormState, fd: FormData): Promise<PlaceFormState> {
  const { t } = await getT();
  return run(fd, () => {
    const id = formPositiveInt(fd, "id");
    updateLocation(id, { name: formString(fd, "name"), kind: formString(fd, "kind") as LocationKind });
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
