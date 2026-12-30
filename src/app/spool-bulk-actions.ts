"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { AppError } from "@/i18n/errors";
import { getT } from "@/i18n/server";
import type { FormState } from "@/lib/form-state";
import { back, runForm, stringEntries } from "@/server/action";
import { assertNotSlot } from "@/server/locations";
import { formPositiveInt, formString } from "@/server/form-data";
import { createBag, moveIntoBag, openBags } from "@/server/stock/spool-bags";
import { moveSpools } from "@/server/stock/spool-move";

// The bulk actions of the catalog's spool table: the ticked spools go to a place, into a bag, or out of their bags. The rules are
// the domain's (the batch move, the bag writers); the checks here only read the form and refuse a bag that is not a bag. Success
// goes back to the table with a message; a refusal comes back to the dialog as a translated error.

/**
 * Where the form goes back to: the catalog, the Locations page, a filament page, or the page of one scanned spool (the moves on
 * that page), with their query (the same kind of rule as the spool use form). Only paths of this app: no scheme, no host.
 */
const SAFE_RETURN = /^\/(catalog|locations|filaments\/\d+|s\/[A-Za-z0-9-]+)(\?[A-Za-z0-9_=&%.,+-]*)?$/;

const CODES = z.array(z.string().min(1).max(64)).min(1).max(50);

/** The ticked spool codes: a JSON list in the field `codes`, 1 to 50 of them. */
function codesOf(fd: FormData): string[] {
  const parsed = (() => {
    try {
      return CODES.safeParse(JSON.parse(formString(fd, "codes")));
    } catch {
      // a field that is not JSON is not a crash: it is refused below as "no spool picked", the same answer as an empty list
      return null;
    }
  })();
  if (!parsed?.success) throw new AppError("catalog.bulk.error.none");
  return parsed.data;
}

/** A place field: the empty text is "no place" (null); anything else must be the id of a place. */
const placeOrNone = (fd: FormData, key: string): number | null => (formString(fd, key) === "" ? null : formPositiveInt(fd, key));

/** The place the form returns to, or the catalog when the field is missing or not a catalog address. */
const returnOf = (fd: FormData): string => {
  const ret = formString(fd, "returnTo");
  return SAFE_RETURN.test(ret) ? ret : "/catalog?view=spools";
};

/** Moves the ticked spools to a place (or to "no place"). A slot is never a target here: the slot tab loads them. */
export async function moveSpoolsBulkAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const raw = stringEntries(fd);
  const r = await runForm(() => {
    const codes = codesOf(fd);
    const to = placeOrNone(fd, "locationId");
    if (to !== null) assertNotSlot(to);
    moveSpools({ moves: codes.map((spoolCode) => ({ spoolCode, toLocationId: to })) });
    return codes.length;
  }, raw);
  if (r.failed) return r.failed;
  revalidatePath("/", "layout");
  back(returnOf(fd), "ok", (await getT()).t("catalog.bulk.moved", { count: r.value }));
}

/**
 * Puts the ticked spools into a bag: a new one (made under the chosen place, named as given or by default), or an existing bag.
 * Only a sealed or open spool goes into a bag; an existing bag must be a bag.
 */
export async function bagSpoolsBulkAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const raw = stringEntries(fd);
  const r = await runForm(() => {
    const codes = codesOf(fd);
    if (formString(fd, "mode") === "existing") {
      moveIntoBag(codes, formPositiveInt(fd, "bagId"));
    } else {
      const name = formString(fd, "name").trim();
      // no parentId field: the user did not pick a place, so the domain's default applies (where the spool is)
      const parentId = fd.has("parentId") ? placeOrNone(fd, "parentId") : undefined;
      createBag({ spoolCodes: codes, name: name === "" ? undefined : name, parentId });
    }
    return codes.length;
  }, raw);
  if (r.failed) return r.failed;
  revalidatePath("/", "layout");
  back(returnOf(fd), "ok", (await getT()).t("catalog.bulk.bagged", { count: r.value }));
}

/**
 * Opens the ticked bags: their spools go to the bag's place (the top level for a bag at the top), and the bags are removed. All or
 * nothing: a bag that cannot be opened (it holds places) refuses the whole list.
 */
export async function openBagsBulkAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const raw = stringEntries(fd);
  const r = await runForm(() => {
    const ids = z
      .array(z.number().int().positive())
      .min(1)
      .max(50)
      .safeParse(JSON.parse(formString(fd, "bagIds") || "[]"));
    if (!ids.success) throw new AppError("catalog.bulk.error.noBag");
    return openBags(ids.data);
  }, raw);
  if (r.failed) return r.failed;
  revalidatePath("/", "layout");
  back(returnOf(fd), "ok", (await getT()).t("catalog.bulk.opened", { n: r.value }));
}
