"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { AppError, appMsg, translateError } from "@/i18n/errors";
import { getT } from "@/i18n/server";
import { FIELDS, ORIGINS, type Origin } from "@/lib/fields";
import type { FormState } from "@/lib/form-state";
import type { PurchaseReviewState } from "@/lib/purchase-review";
import type { SpoolEventReviewState } from "@/lib/spool-event-review";
import { createProfileFromCatalog, readCatalogHidden } from "@/server/catalogdb/save";
import { loadDemo, removeDemo } from "@/server/demo";
import { back, forward, guard, runForm, stringEntries } from "@/server/action";
import { importFlashKind, importSummary } from "@/server/export";
import { IMPORT_REFUSAL_KEY, importDataFile } from "@/server/export/import-file";
import {
  addNote,
  addSource,
  clearProvenance,
  createProfile,
  deleteNote,
  deletePrintProfile,
  deleteProfile,
  deleteSource,
  parseSettingsText,
  savePrintProfile,
  specInputSchema,
  updateProfile,
  type ProfileValues,
  type ProvenanceMap,
  type SpecInput,
} from "@/server/profiles";
import { formPositiveInt, formString } from "@/server/form-data";
import { optFailReason, optWasteG } from "@/server/stock/input";
import { setListedPrintsProject, updateListedPrintFacts } from "@/server/stock/prints";
import { addPrintEntry } from "@/server/stock/print-entry";
import { changeText, eventReviewUrl, parseChange, readChangeForm, readEventInput } from "@/server/spool-event-form";
import {
  addSpool,
  addSpoolEvent,
  applyPrintCostRecalc,
  applyPurchaseUpdate,
  applySpoolEventChange,
  createPurchase,
  deletePurchase,
  deleteSpool,
  eventNeedsReview,
  mergeSelectedPrints,
  planPurchaseUpdate,
  planSpoolEventChange,
  previewPurchaseUpdate,
  updateSpool,
} from "@/server/stock";
import { getSystemCurrency } from "@/server/system-currency";
import { deleteDocument, saveUploadBytes, type DocKind } from "@/server/uploads";
import { todayIso } from "@/lib/format";

// the readers of the form data live in server/form-data.ts; the short names keep the actions below readable
const str = formString;
const int = formPositiveInt;

// ---- anyagprofil ------------------------------------------------------------------------

export async function saveProfileAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const raw = stringEntries(fd);
  const idRaw = str(fd, "id");
  const values: ProfileValues = {};
  const prov: ProvenanceMap = {};
  for (const f of FIELDS) {
    values[f.key] = str(fd, `f.${f.key}`);
    const o = str(fd, `o.${f.key}`);
    if ((ORIGINS as readonly string[]).includes(o)) prov[f.key] = { origin: o as Origin };
  }
  const r = await runForm(() => {
    const parsedSpecs = z
      .array(specInputSchema)
      .max(80)
      .safeParse(JSON.parse(str(fd, "specs") || "[]"));
    // a thrown AppError reaches the user as the same single translated message the old early return gave
    if (!parsedSpecs.success) throw new AppError("profile.error.invalidSpecs");
    const specs: SpecInput[] = parsedSpecs.data;
    if (!idRaw) {
      // a form that was filled from the catalogue carries the entry id: the save checks the "already there" rule once more
      // and writes the source row; a manual save has no such field and creates the profile as before
      const fromCatalog = readCatalogHidden((name) => str(fd, name));
      return fromCatalog ? createProfileFromCatalog(values, prov, specs, fromCatalog) : createProfile(values, prov, { specs });
    }
    const id = Number(idRaw);
    updateProfile(id, values, prov, { specs });
    // az űrlapon „nincs megadva”-ra állított eredetjelölést töröljük
    clearProvenance(
      id,
      FIELDS.filter((f) => !prov[f.key]).map((f) => f.key),
    );
    return id;
  }, raw);
  if (r.failed) return r.failed;
  revalidatePath("/", "layout");
  back(`/filaments/${r.value}`, "ok", (await getT()).t("profile.saved"));
}

export async function deleteProfileAction(fd: FormData) {
  const id = int(fd, "id");
  const { t } = await getT();
  const r = deleteProfile(id);
  revalidatePath("/", "layout");
  if (!r.ok) back(`/filaments/${id}`, "err", r.error ? translateError(r.error, t)[0] : t("profile.error.notDeletable"));
  back("/catalog", "ok", t("profile.deleted"));
}

export async function addNoteAction(fd: FormData) {
  const id = int(fd, "profileId");
  await guard(`/filaments/${id}`, "#jegyzetek", "note.added", () =>
    addNote(id, { body: str(fd, "body"), notedAt: str(fd, "notedAt") || todayIso() }),
  );
}
export async function deleteNoteAction(fd: FormData) {
  const id = int(fd, "profileId");
  await guard(`/filaments/${id}`, "#jegyzetek", "note.deleted", () => deleteNote(id, int(fd, "noteId")));
}

export async function addSourceAction(fd: FormData) {
  const id = int(fd, "profileId");
  await guard(`/filaments/${id}`, "#forrasok", "source.added", () =>
    addSource(id, {
      url: str(fd, "url"),
      title: str(fd, "title"),
      sourceType: str(fd, "sourceType") as "manufacturer",
      retrievedAt: str(fd, "retrievedAt"),
      excerpt: str(fd, "excerpt"),
      fields: str(fd, "fields")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    }),
  );
}
export async function deleteSourceAction(fd: FormData) {
  const id = int(fd, "profileId");
  await guard(`/filaments/${id}`, "#forrasok", "source.deleted", () => deleteSource(id, int(fd, "sourceId")));
}

export async function savePrintProfileAction(fd: FormData) {
  const id = int(fd, "profileId");
  const ppId = str(fd, "printProfileId") ? int(fd, "printProfileId") : undefined;
  await guard(`/filaments/${id}`, "#profilok", "printProfile.saved", () =>
    savePrintProfile(
      id,
      {
        name: str(fd, "name"),
        slicer: str(fd, "slicer"),
        printer: str(fd, "printer"),
        nozzleDiameterMm: str(fd, "nozzleDiameterMm"),
        nozzleMaterial: str(fd, "nozzleMaterial"),
        version: str(fd, "version"),
        notes: str(fd, "notes"),
        origin: (str(fd, "origin") || "own") as Origin,
        settings: parseSettingsText(str(fd, "settings")),
      },
      ppId,
    ),
  );
}
export async function deletePrintProfileAction(fd: FormData) {
  const id = int(fd, "profileId");
  await guard(`/filaments/${id}`, "#profilok", "printProfile.deleted", () => deletePrintProfile(id, int(fd, "printProfileId")));
}

// ---- tekercsek --------------------------------------------------------------------------

/** The place picker sends `locationId` for a place of the tree and `location` for a text, never both. */
const pickedPlace = (fd: FormData): number | undefined => (str(fd, "locationId") === "" ? undefined : int(fd, "locationId"));

const spoolFields = (fd: FormData) => ({
  status: (str(fd, "status") || "sealed") as "sealed",
  initialWeightG: str(fd, "initialWeightG"),
  remainingG: str(fd, "remainingG"),
  remainingOrigin: str(fd, "remainingOrigin"),
  receivedAt: str(fd, "receivedAt"),
  openedAt: str(fd, "openedAt"),
  location: str(fd, "location"),
  locationId: pickedPlace(fd),
  storageMethod: str(fd, "storageMethod"),
  moistureState: str(fd, "moistureState"),
  notes: str(fd, "notes"),
});

export async function addSpoolAction(fd: FormData) {
  const id = int(fd, "profileId");
  await guard(`/filaments/${id}`, "#keszlet", "spool.added", () => addSpool(id, spoolFields(fd)));
}
export async function updateSpoolAction(fd: FormData) {
  const id = int(fd, "profileId");
  await guard(`/filaments/${id}`, "#keszlet", "spool.updated", () => updateSpool(int(fd, "spoolId"), spoolFields(fd)));
}
export async function deleteSpoolAction(fd: FormData) {
  const id = int(fd, "profileId");
  await guard(`/filaments/${id}`, "#keszlet", "spool.deleted", () => deleteSpool(int(fd, "spoolId")));
}
/** A katalógusból indított űrlap oda tér vissza (csak /catalog és szűrő-paraméterei engedettek). */
const SAFE_RETURN = /^\/catalog(\?[A-Za-z0-9_=&%.,+-]*)?$/;

export async function addSpoolEventAction(fd: FormData) {
  const id = int(fd, "profileId");
  const ret = str(fd, "returnTo");
  const toCatalog = SAFE_RETURN.test(ret);
  const input = readEventInput(fd, todayIso());
  // An event that goes last is written as always. One dated before a stored event recalculates the later events and the spool,
  // so it is NOT written here: it goes to the summary, and only the approval there writes it. A form that fails to read (bad
  // date, missing amount) falls through to the write below, which reports the same error as ever.
  const spoolId = Number(str(fd, "spoolId"));
  if (Number.isInteger(spoolId) && spoolId > 0 && eventNeedsReview(spoolId, input))
    forward(eventReviewUrl(id, spoolId, { kind: "add", input }, toCatalog ? ret : ""));
  await guard(toCatalog ? ret : `/filaments/${id}`, toCatalog ? "" : "#keszlet", "spool.eventAdded", () =>
    addSpoolEvent(int(fd, "spoolId"), input),
  );
}

/**
 * Step one of editing or deleting an event: nothing is written. The change is read from the form and its plan comes back for
 * the user to confirm. A plan with a block is returned too (the summary says why it cannot be saved).
 */
export async function previewSpoolEventChangeAction(_prev: SpoolEventReviewState, fd: FormData): Promise<SpoolEventReviewState> {
  const raw = stringEntries(fd);
  const r = await runForm(() => {
    const change = readChangeForm(fd, todayIso());
    return { plan: planSpoolEventChange(int(fd, "spoolId"), change), change: changeText(change) };
  }, raw);
  if (r.failed) return r.failed;
  return { errors: [], values: raw, review: r.value };
}

/**
 * Step two: the confirmed summary. The server recomputes the plan from the same change and writes only if its fingerprint is the
 * one the user saw. If not (or on any other failure) the summary is rebuilt from the current state next to the message.
 */
export async function applySpoolEventChangeAction(_prev: SpoolEventReviewState, fd: FormData): Promise<SpoolEventReviewState> {
  const raw = stringEntries(fd);
  const spoolId = int(fd, "spoolId");
  const r = await runForm(() => {
    applySpoolEventChange(spoolId, parseChange(str(fd, "change")), str(fd, "fingerprint"));
  }, raw);
  if (r.failed) {
    const again = await runForm(() => planSpoolEventChange(spoolId, parseChange(str(fd, "change"))), raw);
    return again.failed ? r.failed : { ...r.failed, review: { plan: again.value, change: str(fd, "change") } };
  }
  revalidatePath("/", "layout");
  const ret = str(fd, "returnTo");
  const toCatalog = SAFE_RETURN.test(ret);
  const done = (await getT()).t("spool.eventChanged");
  if (toCatalog) back(ret, "ok", done);
  back(`/filaments/${int(fd, "profileId")}`, "ok", done, "#keszlet");
}

// ---- vásárlás ---------------------------------------------------------------------------

// The one reader of the purchase form (new and edit): the header fields and the items JSON. `id` is the stored item row of the
// edit form; the create form has none (createPurchase strips it).
const purchaseFormItems = z.array(
  z.object({
    id: z.union([z.string(), z.number()]).nullish(),
    profileId: z.coerce.number().int().positive(appMsg("purchase.error.pickProfile")),
    variant: z.string(),
    quantity: z.string(),
    unitPrice: z.string(),
    shippingShare: z.string(),
    discountShare: z.string(),
  }),
);

function readPurchaseForm(fd: FormData) {
  return {
    purchasedAt: str(fd, "purchasedAt"),
    seller: str(fd, "seller"),
    sellerUrl: str(fd, "sellerUrl"),
    orderReference: str(fd, "orderReference"),
    // the purchase is written in the system currency: the form only shows it, a submitted value is not read
    currency: getSystemCurrency(),
    shippingTotal: str(fd, "shippingTotal"),
    discountTotal: str(fd, "discountTotal"),
    orderTotal: str(fd, "orderTotal"),
    notes: str(fd, "notes"),
    receivedAt: str(fd, "receivedAt"),
    location: str(fd, "location"),
    locationId: pickedPlace(fd),
    items: purchaseFormItems.parse(JSON.parse(str(fd, "items") || "[]")).map((i) => ({ ...i, id: i.id ?? null })),
  };
}

export async function createPurchaseAction(_prev: FormState, fd: FormData): Promise<FormState> {
  const raw = stringEntries(fd);
  const r = await runForm(() => {
    createPurchase({ ...readPurchaseForm(fd), sourceKind: "manual", sourceReference: null });
  }, raw);
  if (r.failed) return r.failed;
  revalidatePath("/", "layout");
  back("/purchases", "ok", (await getT()).t("purchase.created"));
}

/**
 * Step one of a purchase edit: nothing is written. The form is read like the create form, the source of the purchase stays the
 * stored one (the form has no field for it), and the plan comes back for the user to confirm.
 */
export async function previewPurchaseUpdateAction(_prev: PurchaseReviewState, fd: FormData): Promise<PurchaseReviewState> {
  const raw = stringEntries(fd);
  const r = await runForm(() => {
    const { plan, input } = previewPurchaseUpdate(int(fd, "id"), readPurchaseForm(fd));
    return { plan, input: JSON.stringify(input) };
  }, raw);
  if (r.failed) return r.failed;
  return { errors: [], values: raw, review: r.value };
}

/**
 * Step two: the confirmed summary. The server recomputes the plan from the same input and writes only if its fingerprint is the
 * one the user saw. If not (or on any other failure) the summary is rebuilt from the current state next to the message.
 */
export async function applyPurchaseUpdateAction(_prev: PurchaseReviewState, fd: FormData): Promise<PurchaseReviewState> {
  const raw = stringEntries(fd);
  const r = await runForm(() => {
    // the currency confirmation is the checkbox of the review (shown only when the stored currency differs)
    applyPurchaseUpdate(
      int(fd, "id"),
      JSON.parse(str(fd, "input")),
      str(fd, "fingerprint"),
      undefined,
      str(fd, "confirm_currency") === "on",
    );
  }, raw);
  if (r.failed) {
    const again = await runForm(() => planPurchaseUpdate(int(fd, "id"), JSON.parse(str(fd, "input"))), raw);
    return again.failed ? r.failed : { ...r.failed, review: { plan: again.value, input: str(fd, "input") } };
  }
  revalidatePath("/", "layout");
  back("/purchases", "ok", (await getT()).t("purchase.updated"));
}

export async function deletePurchaseAction(fd: FormData) {
  await guard("/purchases", "", "purchase.deleted", () => deletePurchase(int(fd, "id")));
}

// ---- nyomtatások ------------------------------------------------------------------------

/** The list's merge: the ticked prints become one, the picked target keeps its own name, note and failed flag. */
export async function mergePrintsAction(fd: FormData) {
  const ids = fd
    .getAll("ids")
    .map((v) => Number(v))
    .filter((n) => Number.isInteger(n) && n > 0);
  // the target is read inside the guard: a form with no radio picked is a user error, shown as a flash, not a thrown page
  await guard("/prints", "", "prints.merged", () => mergeSelectedPrints(Number(str(fd, "target")), ids));
}

/**
 * The list's bulk project: "Set" gives every ticked print the typed project (an empty one is refused), "Clear" removes theirs.
 * No ticked print writes nothing. The mode is an argument: React does not send the name of a button that has its own
 * formAction.
 */
export async function setPrintProjectAction(mode: "set" | "clear", fd: FormData) {
  const ids = fd
    .getAll("ids")
    .map((v) => Number(v))
    .filter((n) => Number.isInteger(n) && n > 0);
  const clear = mode === "clear";
  await guard("/prints", "", clear ? "prints.project.cleared" : "prints.project.saved", () =>
    setListedPrintsProject(ids, clear ? null : str(fd, "setProject")),
  );
}

/**
 * The edit page's save: the name, the note, the project, the failed flag and the waste or failure reason of one print. An empty
 * name is the unnamed print.
 */
export async function updatePrintAction(fd: FormData) {
  const id = int(fd, "id"); // a hidden field the page writes: a bad value is a broken form, not a user error
  const name = str(fd, "name");
  const note = str(fd, "note");
  const failed = fd.get("failed") === "1";
  // the printer field is sent only when the form shows a choice (two or more printers): without it the printer stays as it is
  const pr = str(fd, "printer");
  const printerProfileId = fd.has("printer") ? (pr === "" ? null : Number(pr)) : undefined;
  // the form posts both the waste and the reason (it works without JavaScript): only the one the failed box allows is read, the
  // other is cleared by the flag; a form without the fields keeps the stored values
  await guard(`/prints/${id}`, "", "prints.saved", () =>
    updateListedPrintFacts(id, {
      name,
      note,
      failed,
      printerProfileId,
      project: fd.has("project") ? str(fd, "project") : undefined,
      wasteG: !failed && fd.has("wasteG") ? optWasteG.parse(str(fd, "wasteG")) : undefined,
      failReason: failed && fd.has("failReason") ? optFailReason.parse(str(fd, "failReason")) : undefined,
    }),
  );
}

/** The approval of the "recalculate from today's prices" review of one print. The apply step re-plans inside its
 * transaction and refuses a plan that changed since the review, so a price changed in the meantime is never written stale. */
export async function recalcPrintCostAction(fd: FormData) {
  const id = int(fd, "printId"); // a hidden field the review page writes: a bad value is a broken form, not a user error
  await guard(`/prints/${id}`, "", "prints.recalc.applied", () => {
    applyPrintCostRecalc(id, str(fd, "fingerprint"));
  });
}

/** The multi-spool entry: one print on the spools of its lines, all or nothing. The lines come as JSON from the form. */
export async function addPrintEntryAction(fd: FormData) {
  await guard("/prints/new", "", "prints.entry.saved", () => {
    const failed = str(fd, "failed") === "1";
    addPrintEntry({
      name: str(fd, "name"),
      at: str(fd, "at"),
      note: str(fd, "note"),
      project: str(fd, "project"),
      failed,
      wasteG: failed ? null : str(fd, "wasteG"),
      failReason: failed ? str(fd, "failReason") : null,
      printerProfileId: str(fd, "printer"),
      lines: JSON.parse(str(fd, "lines") || "[]"),
    });
  });
}

// ---- dokumentumok -----------------------------------------------------------------------

export async function uploadAction(fd: FormData) {
  const id = int(fd, "profileId");
  const { t } = await getT();
  const file = fd.get("file");
  let err: string | null = null;
  if (!(file instanceof File)) err = t("common.noFile");
  else {
    const r = await saveUploadBytes(id, file.name, Buffer.from(await file.arrayBuffer()), str(fd, "kind") as DocKind);
    if (!r.ok) err = translateError(r.error, t)[0];
  }
  revalidatePath(`/filaments/${id}`);
  back(`/filaments/${id}`, err ? "err" : "ok", err ?? t("upload.done"), "#dokumentumok");
}
export async function deleteDocumentAction(fd: FormData) {
  const id = int(fd, "profileId");
  await guard(`/filaments/${id}`, "#dokumentumok", "document.deleted", () => deleteDocument(id, int(fd, "documentId")));
}

/** Saját JSON export vagy CSV visszaolvasása. */
export async function importFileAction(fd: FormData) {
  const { t } = await getT();
  const file = fd.get("file");
  let msg = "";
  let kind: "ok" | "err" = "ok";
  if (!(file instanceof File)) {
    kind = "err";
    msg = t("common.noFile");
  } else {
    const r = importDataFile(file.name, Buffer.from(await file.arrayBuffer()), t);
    if (r.ok) {
      msg = importSummary(r.report, t);
      kind = importFlashKind(r.report);
    } else {
      kind = "err";
      msg = t(IMPORT_REFUSAL_KEY[r.refusal]);
    }
  }
  revalidatePath("/", "layout");
  back("/data", kind, msg);
}

// ---- DEMO adatok -------------------------------------------------------------------------

/** Demo adatok betöltése az üres állapotból (kitalált, DEMO jelölésű tételek). */
export async function loadDemoAction() {
  await guard("/catalog", "", "demo.loaded", () => void loadDemo());
}

/** Az összes DEMO tétel törlése (a saját adatokhoz nem nyúl). */
export async function removeDemoAction() {
  await guard("/data", "", "demo.removed", () => removeDemo());
}
