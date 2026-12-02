import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { translateError } from "@/i18n/errors";
import { getT } from "@/i18n/server";

// The one place that turns the outcome of a server action into what the user sees: a translated error, a revalidation
// and a `?ok=` / `?err=` redirect. NOT a "use server" module on purpose: everything exported from one would become a
// public endpoint, and Next allows only async functions there. Only the action files import this.
//
// Documented exceptions (they do not go through `guard`, because their flow differs and a template would change it):
//   - deleteProfileAction: returns a result object and revalidates BEFORE the redirect, ok or err
//   - uploadAction: revalidates `/filaments/<id>` (not the layout) and redirects to the documents section
//   - importFileAction: three outcomes (the silent catch in it is a separate concern)
//   - clearPrinterAction, clearDryerAction, getEquipmentAction, setLanguageAction: no redirect, no flash
// Those that redirect still build their URL through `back`, so nothing else spells a `?ok=` URL.

/** A HATÁR: az elkapott hibát itt fordítjuk a felhasználó nyelvére (AppError, Zod appMsg). */
export const zmsg = async (e: unknown) => translateError(e, (await getT()).t);

/** The flash URL as a pure string: `?` or `&` joined, the message percent-encoded, the hash last. */
export const flashUrl = (path: string, kind: "ok" | "err", msg: string, hash = ""): string =>
  `${path}${path.includes("?") ? "&" : "?"}${kind}=${encodeURIComponent(msg)}${hash}`;

export const back = (path: string, kind: "ok" | "err", msg: string, hash = ""): never => redirect(flashUrl(path, kind, msg, hash));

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
