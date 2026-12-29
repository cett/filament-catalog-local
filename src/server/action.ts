import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { translateError } from "@/i18n/errors";
import { getT } from "@/i18n/server";
import type { FormState } from "@/lib/form-state";

// The one place that turns the outcome of a server action into what the user sees: a translated error, a revalidation
// and a `?ok=` / `?err=` redirect. NOT a "use server" module on purpose: everything exported from one would become a
// public endpoint, and Next allows only async functions there. Only the action files import this.
//
// Documented exceptions (they do not go through `guard`, because their flow differs and a template would change it):
//   - deleteProfileAction: returns a result object and revalidates BEFORE the redirect, ok or err
//   - uploadAction: revalidates `/filaments/<id>` (not the layout) and redirects to the documents section
//   - importFileAction: three outcomes (its catch logs a warning and answers with the unreadable message)
//   - clearPrinterAction, clearDryerAction, deleteDryerAction, getEquipmentAction, setLanguageAction: no redirect, no flash
// Those that redirect still build their URL through `back`, so nothing else spells a `?ok=` URL. The form-state actions
// (profile, purchase, printer, dryer) share `runForm` for the failure half; their success step stays in the action.

/** A HATÁR: az elkapott hibát itt fordítjuk a felhasználó nyelvére (AppError, Zod appMsg). */
export const zmsg = async (e: unknown) => translateError(e, (await getT()).t);

/** The flash URL as a pure string: `?` or `&` joined, the message percent-encoded, the hash last. */
export const flashUrl = (path: string, kind: "ok" | "err", msg: string, hash = ""): string =>
  `${path}${path.includes("?") ? "&" : "?"}${kind}=${encodeURIComponent(msg)}${hash}`;

// A function declaration (not an arrow const): TypeScript only treats a call as terminating when the callee is declared
// with an explicit `never` type, and the form actions end with `back(...)` instead of a return.
export function back(path: string, kind: "ok" | "err", msg: string, hash = ""): never {
  return redirect(flashUrl(path, kind, msg, hash));
}

/**
 * A redirect with no flash: the address already says what the user sees (the summary page of a change that is not written yet,
 * where nothing was done and so there is nothing to report). Like `back`, the one place in `src` that imports `redirect`.
 */
export function forward(path: string): never {
  return redirect(path);
}

/** Every string entry of the form (files are skipped): the raw values a failed form action hands back to refill the form. */
export function stringEntries(fd: FormData): Record<string, string> {
  const raw: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (typeof v === "string") raw[k] = v;
  return raw;
}

export type FormRun<T> = { failed: FormState } | { failed: null; value: T };

/**
 * The failure half of a form-state action (useActionState): runs the SYNC `run`; a throw becomes
 * `{ errors, values }` (translated, with the raw `values` to refill the form), otherwise the value of `run` comes back.
 * The caller does its success step AFTER this returns (revalidate + `back`, or the ok state), never inside `run`: a
 * redirect is an exception, and one thrown inside the try would be caught and shown as an error list.
 */
export async function runForm<T>(run: () => T, values: Record<string, string>): Promise<FormRun<T>> {
  try {
    return { failed: null, value: run() };
  } catch (e) {
    return { failed: { errors: await zmsg(e), values } };
  }
}

/** Kis űrlapok közös hibakezelése: hiba esetén visszairányít az üzenettel. `okKey`: a sikerüzenet szótári kulcsa. */
export async function guard(path: string, hash: string, okKey: string, fn: () => void) {
  const { t } = await getT();
  let err: string | null = null;
  try {
    fn();
  } catch (e) {
    err = (await zmsg(e)).join(" · ");
  }
  revalidatePath("/", "layout");
  back(path, err ? "err" : "ok", err ?? t(okKey), hash);
}
