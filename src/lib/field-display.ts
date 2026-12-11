// How the structured profile fields are shown as text (datasheet, comparison). Pure: no React, no i18n state, so the same
// function serves the server pages and the client form. The older fields keep their own rendering in the callers.

import { INTL_LOCALE, type Locale, type TFn } from "@/i18n/core";
import { fieldOptionKey, type FieldDef } from "./fields";
import { ISO_COUNTRY_CODES, splitList } from "./profile-values";

/** The country name in the UI language ("Magyarország", "Hungary"); the code itself when the runtime has no name for it. */
export function countryName(code: string, locale: Locale): string {
  return new Intl.DisplayNames([INTL_LOCALE[locale]], { type: "region", fallback: "code" }).of(code) ?? code;
}

/** The select options of the country field: every ISO code with its name in the UI language, sorted by that name. */
export function countryOptions(locale: Locale): { value: string; label: string }[] {
  const names = new Intl.DisplayNames([INTL_LOCALE[locale]], { type: "region", fallback: "code" });
  const collator = new Intl.Collator(INTL_LOCALE[locale]);
  return ISO_COUNTRY_CODES.map((code) => ({ value: code, label: names.of(code) ?? code })).sort((a, b) =>
    collator.compare(a.label, b.label),
  );
}

/** Field types whose stored value is shown through `structuredText` (the rest render as before). */
const STRUCTURED_TYPES = new Set(["hexlist", "tags", "eans", "country"]);

/**
 * The display text of a structured value, or `null` when the field is not one of them (the caller renders it as it always did).
 * - a marker select shows its translated label (`fieldopt.finishKind.matte` -> "Matt"); the material family keeps its raw value
 * - the country shows its name and code: "Magyarország (HU)"
 * - the list types show their items separated by a comma and a space
 */
export function structuredText(f: FieldDef, value: string | number | boolean | null, t: TFn, locale: Locale): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (f.type === "select" && f.key !== "materialFamily") return t(fieldOptionKey(f.key, String(value)));
  if (!STRUCTURED_TYPES.has(f.type)) return null;
  const s = String(value);
  if (f.type === "country") return `${countryName(s, locale)} (${s})`;
  return splitList(s).join(", ");
}
