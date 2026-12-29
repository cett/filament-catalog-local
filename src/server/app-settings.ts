import { legacyCatalogSetting } from "@/config/env";
import { getDb, type DBX } from "@/db/client";
import { AppError } from "@/i18n/errors";
import { checkCatalogAddress } from "@/lib/catalog-address";
import {
  ADVANCED_FIELDS,
  CATALOG_ADDRESS_KEY,
  CATALOG_ENABLED_KEY,
  LABEL_BASE_URL_KEY,
  LOW_STOCK_KEY,
  LOW_STOCK_MAX_G,
  LOW_STOCK_MIN_G,
  MCP_ENABLED_KEY,
  REST_ENABLED_KEY,
  advancedField,
  parseAdvancedValue,
  parseCatalogAddress,
  parseCatalogEnabled,
  parseLowStockG,
  parseMcpEnabled,
  parseRestEnabled,
  parseLowStockText,
  parseWholeInRange,
  type AdvancedKey,
  type AdvancedValues,
} from "@/lib/app-settings";
import type { FitTuning } from "@/lib/fit";
import { LABEL_BASE_URL_MAX, parseLabelBaseUrl } from "@/lib/label-base-url";
import { audit } from "@/server/audit";
import { clearSetting, getSetting, setSetting, storedT } from "@/server/settings";

/** The saved base address of the labels, or null. A value changed by hand in the database that does not pass counts as none. */
export function getLabelBaseUrl(db: DBX = getDb()): string | null {
  return parseLabelBaseUrl(getSetting(LABEL_BASE_URL_KEY, db) ?? "");
}

/**
 * Saves the base address of the labels; a blank text removes it. AppError("settings.labelBaseUrl.invalid") for anything but
 * http or https, a host and an optional port: nothing is stored then. The log names the saved address: it is printed on labels,
 * so a change of it has to be visible.
 */
export function saveLabelBaseUrl(text: string, db: DBX = getDb()): void {
  const blank = text.trim() === "";
  const url = blank ? null : parseLabelBaseUrl(text);
  if (!blank && url === null) throw new AppError("settings.labelBaseUrl.invalid", { max: LABEL_BASE_URL_MAX });
  const run = (tx: DBX) => {
    if (url === null) clearSetting(LABEL_BASE_URL_KEY, tx);
    else setSetting(LABEL_BASE_URL_KEY, url, tx);
    const line = url === null ? storedT(tx)("audit.settings.labelUrlCleared") : storedT(tx)("audit.settings.labelUrl", { url });
    audit("settings", null, "label-base-url", line, tx);
  };
  if ("rollback" in db) run(db);
  else db.transaction((tx) => run(tx));
}

/** The low-stock limit in effect. Read on every call, no process-level cache (see getSystemCurrency). */
export function getLowStockG(db: DBX = getDb()): number {
  return parseLowStockG(getSetting(LOW_STOCK_KEY, db));
}

/** Saves the limit. AppError("settings.lowStock.invalid") for anything but a whole number of grams in the range. */
export function saveLowStockG(text: string, db: DBX = getDb()): void {
  const g = parseLowStockText(text);
  if (g === null) throw new AppError("settings.lowStock.invalid", { min: LOW_STOCK_MIN_G, max: LOW_STOCK_MAX_G });
  setSetting(LOW_STOCK_KEY, String(g), db);
  audit("settings", null, "low-stock", storedT(db)("audit.settings.lowStock", { g }), db);
}

/**
 * The catalogue address in effect (see parseCatalogAddress). Read on every call, no process-level cache. While the key was never
 * saved, a valid address in the 0.3.0 environment variable is the starting value (an upgrade keeps a mirror).
 */
export function getCatalogAddress(db: DBX = getDb()): string {
  const stored = getSetting(CATALOG_ADDRESS_KEY, db);
  if (stored !== null) return parseCatalogAddress(stored);
  const legacy = legacyCatalogSetting();
  const check = legacy === null ? null : checkCatalogAddress(legacy);
  return check?.ok ? check.url : parseCatalogAddress(null);
}

/**
 * Saves the catalogue address after the same check the download makes. AppError("settings.catalog.invalid") for anything the
 * check refuses; nothing is stored then. The stored value is the normalised address the check returns.
 */
export function saveCatalogAddress(text: string, db: DBX = getDb()): void {
  const check = checkCatalogAddress(text);
  if (!check.ok) throw new AppError("settings.catalog.invalid");
  setSetting(CATALOG_ADDRESS_KEY, check.url, db);
}

/**
 * Whether the catalogue search is on. On by default (a missing key). Read on every call. While the key was never saved and the
 * 0.3.0 environment variable is set, the variable decides: on only for a valid address, off for "off", an empty value or a refused
 * address (the download refused those too), so an upgrade never switches a search on that was off.
 */
export function getCatalogEnabled(db: DBX = getDb()): boolean {
  const stored = getSetting(CATALOG_ENABLED_KEY, db);
  if (stored !== null) return parseCatalogEnabled(stored);
  const legacy = legacyCatalogSetting();
  return legacy === null ? true : checkCatalogAddress(legacy).ok;
}

/** Turns the catalogue search on or off. Stored as "1" or "0". */
export function saveCatalogEnabled(on: boolean, db: DBX = getDb()): void {
  setSetting(CATALOG_ENABLED_KEY, on ? "1" : "0", db);
}

/**
 * The catalogue's address and its switch, saved together. The address is checked first (saveCatalogAddress throws before anything
 * is written), so a refused address stores nothing, and the switch is not saved either.
 */
export function saveCatalogSettings(input: { address: string; enabled: boolean }, db: DBX = getDb()): void {
  const run = (tx: DBX) => {
    saveCatalogAddress(input.address, tx);
    saveCatalogEnabled(input.enabled, tx);
    // the address itself is not copied into the log, only whether the search is on
    const st = storedT(tx);
    audit(
      "settings",
      null,
      "catalog",
      st("audit.settings.catalog", { state: st(input.enabled ? "audit.settings.on" : "audit.settings.off") }),
      tx,
    );
  };
  if ("rollback" in db) run(db);
  else db.transaction((tx) => run(tx));
}

/** Whether the MCP endpoint answers. OFF by default; read on every call, so a switch takes effect at the next request. */
export function getMcpEnabled(db: DBX = getDb()): boolean {
  return parseMcpEnabled(getSetting(MCP_ENABLED_KEY, db));
}

/** Turns the MCP endpoint on or off. One audit row, and only when the state changed (saving the same state again is quiet). */
export function saveMcpEnabled(on: boolean, db: DBX = getDb()): void {
  const run = (tx: DBX) => {
    const was = getMcpEnabled(tx);
    setSetting(MCP_ENABLED_KEY, on ? "1" : "0", tx);
    if (was === on) return;
    const st = storedT(tx);
    audit("settings", null, "mcp", st("audit.settings.mcp", { state: st(on ? "audit.settings.on" : "audit.settings.off") }), tx);
  };
  if ("rollback" in db) run(db);
  else db.transaction((tx) => run(tx));
}

/** Whether the REST endpoint answers. OFF by default; read on every call, so a switch takes effect at the next request. */
export function getRestEnabled(db: DBX = getDb()): boolean {
  return parseRestEnabled(getSetting(REST_ENABLED_KEY, db));
}

/** Turns the REST endpoint on or off. One audit row, and only when the state changed (saving the same state again is quiet). */
export function saveRestEnabled(on: boolean, db: DBX = getDb()): void {
  const run = (tx: DBX) => {
    const was = getRestEnabled(tx);
    setSetting(REST_ENABLED_KEY, on ? "1" : "0", tx);
    if (was === on) return;
    const st = storedT(tx);
    audit("settings", null, "rest", st("audit.settings.rest", { state: st(on ? "audit.settings.on" : "audit.settings.off") }), tx);
  };
  if ("rollback" in db) run(db);
  else db.transaction((tx) => run(tx));
}

// ── Haladó blokk: four whole-number settings, read on every call (no process-level cache) ─────────────────────────────

/** Every advanced value in effect now. */
export function getAdvancedValues(db: DBX = getDb()): AdvancedValues {
  return Object.fromEntries(ADVANCED_FIELDS.map((f) => [f.key, parseAdvancedValue(f, getSetting(f.key, db))])) as AdvancedValues;
}

/** One advanced value, read now: the stored whole number, or the default for a missing or invalid one. */
function advancedValue(key: AdvancedKey, db: DBX): number {
  return parseAdvancedValue(advancedField(key), getSetting(key, db));
}

/** The catalogue cache lifetime in milliseconds (the default is 24 hours). */
export function getCacheTtlMs(db: DBX = getDb()): number {
  return advancedValue("cache_ttl_hours", db) * 60 * 60 * 1000;
}

/** The fit thresholds in effect: the headroom above a temperature range and the ease threshold of the capped verdict. */
export function getFitTuning(db: DBX = getDb()): FitTuning {
  return { reserveC: advancedValue("fit_reserve_c", db), hardEase: advancedValue("fit_hard_ease", db) };
}

/** The upload size limit in bytes (the default is 10 MiB). */
export function getUploadMaxBytes(db: DBX = getDb()): number {
  return advancedValue("upload_max_mib", db) * 1024 * 1024;
}

/**
 * Saves the four values together. Every one is checked before anything is written: a refused value fails the save with its own
 * error (AppError, the key of that field) and stores nothing. The writer never stores a value outside the range.
 */
export function saveAdvancedValues(values: Record<AdvancedKey, string>, db: DBX = getDb()): void {
  const checked = ADVANCED_FIELDS.map((f) => {
    const n = parseWholeInRange(values[f.key], f.min, f.max);
    if (n === null) throw new AppError(f.errorKey, { min: f.min, max: f.max });
    return { key: f.key, n };
  });
  // one transaction for the four rows, as the other multi-key savers do (a caller's own transaction is reused)
  const run = (tx: DBX) => {
    for (const { key, n } of checked) setSetting(key, String(n), tx);
    audit("settings", null, "advanced", storedT(tx)("audit.settings.advanced"), tx);
  };
  if ("rollback" in db) run(db);
  else db.transaction((tx) => run(tx));
}
