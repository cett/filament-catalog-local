// Számok / dátumok / pénznem a nyelv szerint. Minden segéd utolsó paramétere a nyelv (alapból "hu").
// Szerveroldalon: `const f = makeFormat(await getLocale())`, kliensen: `makeFormat(useLocale())`.
import { INTL_LOCALE, type Locale } from "@/i18n/core";

export function fmtNum(v: number | null | undefined, digits = 0, locale: Locale = "hu"): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  return new Intl.NumberFormat(INTL_LOCALE[locale], { maximumFractionDigits: digits }).format(v);
}

export function fmtG(v: number | null | undefined, locale: Locale = "hu"): string {
  if (v === null || v === undefined) return "—";
  return v >= 1000 ? `${fmtNum(v / 1000, 2, locale)} kg` : `${fmtNum(v, 0, locale)} g`;
}

export function fmtMoney(v: number | null | undefined, currency = "HUF", locale: Locale = "hu"): string {
  if (v === null || v === undefined) return "—";
  try {
    return new Intl.NumberFormat(INTL_LOCALE[locale], {
      style: "currency",
      currency,
      maximumFractionDigits: currency === "HUF" ? 0 : 2,
    }).format(v);
  } catch {
    // a currency code the runtime does not know: the number and the code are the designed fallback
    return `${fmtNum(v, 2, locale)} ${currency}`;
  }
}

export function fmtDate(v: string | null | undefined, locale: Locale = "hu"): string {
  if (!v) return "—";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  return d.toLocaleDateString(INTL_LOCALE[locale], { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
}

export function fmtDateTime(v: string | null | undefined, locale: Locale = "hu"): string {
  if (!v) return "—";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  // nincs timeZone: a szerver a felhasználó saját gépén fut, így a gép időzónája a helyes
  return d.toLocaleString(INTL_LOCALE[locale], { dateStyle: "medium", timeStyle: "short" });
}

export function fmtRange(min: number | null | undefined, max: number | null | undefined, unit = "", locale: Locale = "hu"): string {
  const u = unit ? ` ${unit}` : "";
  if (min == null && max == null) return "—";
  if (min != null && max != null)
    return min === max ? `${fmtNum(min, 2, locale)}${u}` : `${fmtNum(min, 2, locale)}–${fmtNum(max, 2, locale)}${u}`;
  return `${fmtNum((min ?? max) as number, 2, locale)}${u}`;
}

/**
 * What the money formatter takes as the currency of an amount (cett/filament-catalog-local#58, slice 1a). `uniform` is the predicate
 * "every purchase is in the system currency" (an empty table counts). When it holds, every amount is shown in the system currency,
 * the one its stored value means. When it does not, each amount keeps the currency of its own row. Nothing is converted, so nothing
 * is relabelled.
 */
export type MoneyScope = { currency: string; uniform: boolean };

/** No system currency known: every amount shows the currency of its own row. */
export const ROW_CURRENCY_SCOPE: MoneyScope = { currency: "HUF", uniform: false };

export function moneyCurrency(rowCurrency: string, scope: MoneyScope): string {
  return scope.uniform ? scope.currency : rowCurrency;
}

/** A nyelvhez kötött formázók (kényelmi csomag). A pénznem-hatókör nélkül minden összeg a saját sora pénznemén látszik. */
export function makeFormat(locale: Locale, scope: MoneyScope = ROW_CURRENCY_SCOPE) {
  return {
    num: (v: number | null | undefined, digits = 0) => fmtNum(v, digits, locale),
    g: (v: number | null | undefined) => fmtG(v, locale),
    money: (v: number | null | undefined, currency = "HUF") => fmtMoney(v, moneyCurrency(currency, scope), locale),
    date: (v: string | null | undefined) => fmtDate(v, locale),
    dateTime: (v: string | null | undefined) => fmtDateTime(v, locale),
    range: (min: number | null | undefined, max: number | null | undefined, unit = "") => fmtRange(min, max, unit, locale),
  };
}

/** Biztonságos színminta: csak #RGB / #RRGGBB mehet a style-ba. */
export function safeHex(v: string | null | undefined): string | null {
  return v && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(v) ? v : null;
}

/**
 * "Today" of the app: the server's local calendar day (YYYY-MM-DD). The forms, the server fallbacks and the export stamp all use
 * this one source, so an event is never dated a day apart from the form that posts it. The timezone is the server's (TZ, for
 * example Europe/Budapest in docker-compose), not the browser's, and never UTC.
 */
export function todayIso(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
