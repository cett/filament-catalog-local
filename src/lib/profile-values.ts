// Pure parsers and normalisers for the structured list-like profile fields (colour hex list,
// tags, EAN list, country code). No i18n and no database here: a failure is returned as an error
// token plus parameters, and the validation layer turns it into a translated message.
//
// Every value is stored in one canonical text form, so the same list typed in different ways
// (case, spacing, order, duplicates) ends up as the same stored value.

export type ParseResult = { ok: true; value: string | null } | { ok: false; key: string; params?: Record<string, string | number> };

/** Limits of the list-like fields. Exported so the form, the docs and the tests quote the same numbers. */
export const HEX_LIST_MIN = 2;
export const HEX_LIST_MAX = 8;
export const TAGS_MAX = 20;
export const TAG_MAX_LENGTH = 40;
export const EANS_MAX = 20;
export const TD_MAX_MM = 100;

/** The canonical separator of every stored list. None of the list items can contain it. */
export const LIST_SEPARATOR = ",";

const ok = (value: string | null): ParseResult => ({ ok: true, value });
const fail = (key: string, params?: Record<string, string | number>): ParseResult => ({ ok: false, key, params });

const HEX6 = /^#[0-9a-fA-F]{6}$/;

/** Splits on commas and whitespace; an input with no item at all is "no value" (null), not an error. */
function items(raw: string, separator: RegExp): string[] {
  return raw
    .split(separator)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** `#RRGGBB` list, 2 to 8 colours, upper-case, comma separated. Duplicates are allowed (a gradient can repeat a colour). */
export function parseHexList(raw: string): ParseResult {
  const parts = items(raw, /[,\s;]+/);
  if (parts.length === 0) return ok(null);
  if (parts.some((p) => !HEX6.test(p))) return fail("validation.hexList", { min: HEX_LIST_MIN, max: HEX_LIST_MAX });
  if (parts.length < HEX_LIST_MIN || parts.length > HEX_LIST_MAX)
    return fail("validation.hexList", { min: HEX_LIST_MIN, max: HEX_LIST_MAX });
  return ok(parts.map((p) => p.toUpperCase()).join(LIST_SEPARATOR));
}

/** The stored hex list as an array (display helper, tolerant of an empty or missing value). */
export const splitList = (stored: string | null | undefined): string[] => (stored ? stored.split(LIST_SEPARATOR).filter(Boolean) : []);

/**
 * Tags: split on commas, trimmed, inner whitespace collapsed, lower case, unique, sorted.
 * At most 20 tags of at most 40 characters each. The comma is the separator, so a tag never contains one.
 */
export function parseTags(raw: string): ParseResult {
  const tags = items(raw.normalize("NFC"), /[,\n\r]+/).map((s) => s.replace(/\s+/g, " ").toLowerCase());
  if (tags.length === 0) return ok(null);
  if (tags.some((t) => [...t].length > TAG_MAX_LENGTH)) return fail("validation.tagTooLong", { max: TAG_MAX_LENGTH });
  const unique = [...new Set(tags)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  if (unique.length > TAGS_MAX) return fail("validation.tagsTooMany", { max: TAGS_MAX });
  return ok(unique.join(LIST_SEPARATOR));
}

const EAN_SHAPE = /^(\d{8}|\d{12,14})$/;

/** GS1 mod-10 check digit over the leading digits: true when the last digit matches. Works for 8, 12, 13 and 14 digits. */
export function eanCheckDigitOk(code: string): boolean {
  if (!EAN_SHAPE.test(code)) return false;
  const digits = [...code].map(Number);
  const check = digits.pop() as number;
  // weights 3,1,3,1... counted from the digit next to the check digit
  const sum = digits.reverse().reduce((acc, d, i) => acc + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

/**
 * EAN / GTIN list: 8, 12, 13 or 14 digits each, comma separated in storage, unique, input order kept.
 * Only the shape is enforced here. A wrong check digit is a warning (see `eanWarnings`), because a
 * hand-typed or shortened code should still be storable.
 */
export function parseEans(raw: string): ParseResult {
  const parts = items(raw, /[,\s;]+/);
  if (parts.length === 0) return ok(null);
  if (parts.some((p) => !EAN_SHAPE.test(p))) return fail("validation.eans");
  const unique = [...new Set(parts)];
  if (unique.length > EANS_MAX) return fail("validation.eansTooMany", { max: EANS_MAX });
  return ok(unique.join(LIST_SEPARATOR));
}

/** The stored EAN codes whose check digit is wrong (empty when all are fine or the value is empty). */
export const eanWarnings = (stored: string | null | undefined): string[] => splitList(stored).filter((c) => !eanCheckDigitOk(c));

/** Live form helper: the typed codes of the right shape whose check digit is wrong (a half-typed code is not warned about yet). */
export const typedEanWarnings = (raw: string): string[] => items(raw, /[,\s;]+/).filter((c) => EAN_SHAPE.test(c) && !eanCheckDigitOk(c));

/** Live form helper: the valid #RRGGBB items of what is typed so far, in the stored list form, for the swatch preview. */
export const previewHexes = (raw: string): string =>
  items(raw, /[,\s;]+/)
    .filter((p) => HEX6.test(p))
    .join(LIST_SEPARATOR);

/**
 * The 249 officially assigned ISO 3166-1 alpha-2 codes. Only the codes are listed here: the country NAMES come from the
 * runtime (`Intl.DisplayNames`), so there is no translation file. A fixed list (and not "whatever the runtime knows") keeps
 * the validation the same on every ICU build and rejects the retired and reserved codes the runtime still names
 * (SU, YU, UK, EU, XK...).
 */
export const ISO_COUNTRY_CODES: readonly string[] =
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(
    " ",
  );
const COUNTRY_SET: ReadonlySet<string> = new Set(ISO_COUNTRY_CODES);

/** True for an assigned ISO 3166-1 alpha-2 code in its canonical upper-case form. */
export const isCountryCode = (code: string): boolean => COUNTRY_SET.has(code);

/** Country code: trimmed and upper-cased (lenient input, canonical storage), then checked against the ISO list. */
export function parseCountry(raw: string): ParseResult {
  const code = raw.trim().toUpperCase();
  if (code === "") return ok(null);
  return isCountryCode(code) ? ok(code) : fail("validation.country");
}
